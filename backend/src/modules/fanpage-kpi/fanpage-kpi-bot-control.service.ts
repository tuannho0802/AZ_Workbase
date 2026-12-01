import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, LessThan, Repository } from 'typeorm';
import { Setting } from '../../database/entities/setting.entity';
import { FanpageKpiRunDetail } from '../../database/entities/fanpage-kpi-run-detail.entity';
import {
  parseRunDetails,
  RUN_DETAILS_KEEP_DAYS,
  RunBotPage,
  RunLogLine,
  setBotReport,
} from './fanpage-kpi-run-details';
import {
  applyHeartbeat,
  BOT_STATE_KEY,
  BotHeartbeat,
  BotRequestConflictError,
  BotRunSource,
  BotScanMode,
  BotState,
  BotUserRef,
  cancelScan,
  finishRun,
  parseBotState,
  queueScan,
  startRun,
  viewBotState,
} from './fanpage-kpi-bot-state';

/**
 * Cầu nối web <-> bot quét Facebook (xem giải thích ở `fanpage-kpi-bot-state.ts`).
 * Mọi thay đổi đi qua `mutate()`: khoá dòng `settings` (SELECT ... FOR UPDATE) trong 1 transaction
 * để Admin bấm "Quét ngay" và bot heartbeat cùng lúc không ghi đè lẫn nhau.
 */
const WAIT_DEFAULT_SECONDS = 25;
const WAIT_MAX_SECONDS = 55;
const WAIT_STEP_MS = 2000;

@Injectable()
export class FanpageKpiBotControlService {
  constructor(
    @InjectRepository(Setting)
    private readonly settingRepo: Repository<Setting>,
    @InjectRepository(FanpageKpiRunDetail)
    private readonly runDetailRepo: Repository<FanpageKpiRunDetail>,
    @InjectDataSource() private readonly dataSource: DataSource,
  ) {}

  private async mutate<T>(fn: (state: BotState, now: Date) => T): Promise<T> {
    return this.dataSource.transaction(async (em: EntityManager) => {
      await em.query(
        'INSERT INTO settings (`key`, value, description) VALUES (?, ?, ?) ON DUPLICATE KEY UPDATE `key` = `key`',
        [
          BOT_STATE_KEY,
          '{}',
          'Trạng thái bot Báo cáo KPI Fanpage (heartbeat, yêu cầu Quét ngay, lịch sử chạy). Bot tự ghi, không sửa tay.',
        ],
      );
      const row = await em.getRepository(Setting).findOne({
        where: { key: BOT_STATE_KEY },
        lock: { mode: 'pessimistic_write' },
      });
      const state = parseBotState(row?.value);
      const result = fn(state, new Date());
      await em
        .getRepository(Setting)
        .update({ key: BOT_STATE_KEY }, { value: JSON.stringify(state) });
      return result;
    });
  }

  // ===== Phía web (Admin) =====

  async getStatus() {
    const row = await this.settingRepo.findOne({
      where: { key: BOT_STATE_KEY },
    });
    return viewBotState(parseBotState(row?.value), new Date());
  }

  async requestScan(
    input: { mode: BotScanMode; date?: string },
    user: BotUserRef | null,
  ) {
    try {
      const request = await this.mutate((s, now) =>
        queueScan(s, { ...input, requestedBy: user }, now),
      );
      return { request };
    } catch (e) {
      if (e instanceof BotRequestConflictError)
        throw new ConflictException(e.message);
      throw e;
    }
  }

  async cancelScan() {
    const cancelled = await this.mutate((s) => cancelScan(s));
    return { cancelled };
  }

  // ===== Phía bot (x-bot-secret) =====

  async heartbeat(input: Omit<BotHeartbeat, 'at'> & { claim?: boolean }) {
    const { claim, ...hb } = input;
    const { job } = await this.mutate((s, now) =>
      applyHeartbeat(s, hb, now, claim !== false),
    );
    return { job, serverTime: new Date().toISOString() };
  }

  /**
   * CHỜ TÍN HIỆU (long-poll) cho bot: báo Online như heartbeat, chưa có yêu cầu "Quét" thì giữ kết nối tối đa
   * `waitSeconds` giây, cứ ~2 giây đọc lại (1 câu SELECT nhẹ, không khoá); vừa có yêu cầu là giao việc và trả về ngay.
   * Bot nối lại ngay sau mỗi lần trả về -> Admin bấm "Quét" là bot nhận gần như tức thì, không phải chờ chu kỳ poll.
   * Chỉ chờ khi bot đang RẢNH (`idle`) và có nhận việc (`claim` khác false).
   */
  async waitForJob(
    input: Omit<BotHeartbeat, 'at'> & { claim?: boolean },
    waitSeconds = WAIT_DEFAULT_SECONDS,
  ) {
    const first = await this.heartbeat(input);
    if (first.job || input.status !== 'idle' || input.claim === false) return first;
    const deadline =
      Date.now() +
      Math.min(Math.max(waitSeconds, 5), WAIT_MAX_SECONDS) * 1000;
    while (Date.now() + WAIT_STEP_MS < deadline) {
      await new Promise((r) => setTimeout(r, WAIT_STEP_MS));
      const row = await this.settingRepo.findOne({
        where: { key: BOT_STATE_KEY },
      });
      if (parseBotState(row?.value).request) return this.heartbeat(input);
    }
    return { job: null, serverTime: new Date().toISOString() };
  }

  async startRun(input: {
    source: BotRunSource;
    mode: BotScanMode;
    date?: string;
  }) {
    const id = await this.mutate((s, now) => startRun(s, input, now));
    return { id };
  }

  async finishRun(
    id: string,
    result: {
      status: 'success' | 'failed';
      message?: string;
      dates?: string[];
      pagesOk?: number;
      pagesFailed?: string[];
      pages?: RunBotPage[];
      logs?: RunLogLine[];
    },
  ) {
    const { pages, logs, ...summary } = result;
    const ok = await this.mutate((s, now) => finishRun(s, id, summary, now));
    if (!ok) throw new NotFoundException(`Không thấy lượt chạy ${id}`);
    if (pages || logs) await this.saveBotReport(id, { pages, logs });
    return { ok };
  }

  /** Ghi phần bot báo (từng Page + nhật ký) vào "Chi tiết" lượt quét; dọn chi tiết quá cũ. Lỗi chỉ bỏ qua (phụ trợ). */
  private async saveBotReport(id: string, report: { pages?: RunBotPage[]; logs?: RunLogLine[] }) {
    try {
      await this.dataSource.transaction(async (em) => {
        await em.query(
          'INSERT INTO fanpage_kpi_run_details (run_id, details) VALUES (?, ?) ON DUPLICATE KEY UPDATE run_id = run_id',
          [id, '{}'],
        );
        const row = await em.findOne(FanpageKpiRunDetail, {
          where: { runId: id },
          lock: { mode: 'pessimistic_write' },
        });
        const details = setBotReport(parseRunDetails(row?.details), report);
        await em.update(FanpageKpiRunDetail, { runId: id }, { details: JSON.stringify(details) });
      });
      await this.runDetailRepo.delete({
        createdAt: LessThan(new Date(Date.now() - RUN_DETAILS_KEEP_DAYS * 86_400_000)),
      });
    } catch {
      // Bảng chưa migrate / lỗi ghi -> vẫn giữ kết quả tóm tắt ở lịch sử chạy.
    }
  }

  /** "Chi tiết" 1 lượt quét: tóm tắt (từ lịch sử chạy) + từng Page / số liệu trước-sau / nhật ký. */
  async getRunDetail(id: string) {
    const status = await this.getStatus();
    const run = status.runs.find((r) => r.id === id) ?? null;
    const row = await this.runDetailRepo.findOne({ where: { runId: id } }).catch(() => null);
    if (!run && !row) throw new NotFoundException(`Không thấy lượt chạy ${id}`);
    return { run, details: row ? parseRunDetails(row.details) : null };
  }
}
