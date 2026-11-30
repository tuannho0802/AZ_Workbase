import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, Repository } from 'typeorm';
import { Setting } from '../../database/entities/setting.entity';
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
@Injectable()
export class FanpageKpiBotControlService {
  constructor(
    @InjectRepository(Setting)
    private readonly settingRepo: Repository<Setting>,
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
    },
  ) {
    const ok = await this.mutate((s, now) => finishRun(s, id, result, now));
    if (!ok) throw new NotFoundException(`Không thấy lượt chạy ${id}`);
    return { ok };
  }
}
