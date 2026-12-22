import {
  BadRequestException,
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, EntityManager, In, LessThan, Not, Repository } from 'typeorm';
import { Setting } from '../../database/entities/setting.entity';
import { FanpageKpiRunDetail } from '../../database/entities/fanpage-kpi-run-detail.entity';
import { FanpageKpiBotRun } from '../../database/entities/fanpage-kpi-bot-run.entity';
import { FanpageKpiPageState } from '../../database/entities/fanpage-kpi-page-state.entity';
import { FanpageKpiBotAgent, FanpageKpiBotPageAgent } from '../../database/entities/fanpage-kpi-bot-agent.entity';
import { cleanAgentId, cleanAgentName, evenAssignments, LEGACY_AGENT, pagesOfAgent, splitPages } from './fanpage-kpi-bot-agents';
import { conciseRunMessage, EMPTY_LIST_RE, nextPageStates, RECENT_CLIP_DAYS, resolveEmptyPages, toYmdStr } from './fanpage-kpi-page-states';
import { FanpageKpiService } from './fanpage-kpi.service';
import { User } from '../../database/entities/user.entity';
import { NotificationsService } from '../notifications/notifications.service';
import { PermissionsService } from '../permissions/permissions.service';
import { FanpageRemindersService } from '../fanpages/fanpage-reminders.service';
import { ALERT_RECIPIENTS_KEY, parseAlertRecipients } from './fanpage-kpi-alert-recipients';
import {
  BotAlert,
  DEFAULT_ALERT_FAILED_PAGES,
  clearOfflineMark,
  hostParam,
  missedSlotAlerts,
  offlineAlerts,
  addRunAlerts,
  flushRunDigest,
  isRunAlert,
  rememberAlerts,
  runDigestDue,
  runResultAlert,
  stalledAlert,
} from './fanpage-kpi-bot-watch';
import {
  cutoffOf,
  normalizePaging,
  parseRunLogSettings,
  RUN_LOG_SETTINGS_KEY,
  RunLogSettings,
  rowToRun,
  runToRow,
} from './fanpage-kpi-run-log';
import {
  parseRunDetails,
  RunBotPage,
  RunLogLine,
  setBotReport,
} from './fanpage-kpi-run-details';
import {
  activeAgents,
  agentKey,
  claimableBy,
  forgetAgent,
  hbOf,
  renameAgent,
  resolveAgentKey,
  applyHeartbeat,
  BOT_RUN_STALE_MS,
  BOT_STATE_KEY,
  BotHeartbeat,
  BotRequestConflictError,
  BotRun,
  BotRunSource,
  BotRunMode,
  BotScanMode,
  BotState,
  BotUserRef,
  cancelScan,
  claimFinish,
  closeStoppedRuns,
  fbStatusChange,
  finishRun,
  lostAfterMs,
  parseBotState,
  queueScan,
  releaseFinish,
  runStopReason,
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
  private readonly logger = new Logger(FanpageKpiBotControlService.name);

  constructor(
    @InjectRepository(Setting)
    private readonly settingRepo: Repository<Setting>,
    @InjectRepository(FanpageKpiRunDetail)
    private readonly runDetailRepo: Repository<FanpageKpiRunDetail>,
    @InjectDataSource() private readonly dataSource: DataSource,
    @InjectRepository(FanpageKpiBotRun)
    private readonly runRepo: Repository<FanpageKpiBotRun>,
    @Optional() private readonly notifications?: NotificationsService,
    @Optional() private readonly permissions?: PermissionsService,
    @Optional() @InjectRepository(User) private readonly userRepo?: Repository<User>,
    @Optional() private readonly reminders?: FanpageRemindersService,
    @Optional() private readonly kpi?: FanpageKpiService,
  ) {}

  /**
   * Ghi 1 lượt chạy (bắt đầu / kết thúc) vào bảng lịch sử `fanpage_kpi_bot_runs`. Phụ trợ: lỗi (vd chưa chạy
   * migration) chỉ cảnh báo, KHÔNG làm hỏng heartbeat / báo kết quả của bot.
   */
  private async persistRun(run: BotRun | undefined | null): Promise<void> {
    if (!run) return;
    try {
      await this.runRepo.save(this.runRepo.create(runToRow(run)));
    } catch (err) {
      this.logger.warn(
        `Không ghi được lịch sử lượt quét ${run.id}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
  }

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
    const state = parseBotState(row?.value);
    const now = new Date();
    const view = viewBotState(state, now);
    // Mở trang Báo cáo KPI cũng là 1 lần "kiểm tra sự cố bot": có việc cần ghi / báo thì chạy watchdog (hiếm), không thì chỉ đọc.
    if (this.watchdogDue(state, now, view.online)) {
      try {
        await this.watchdog();
        const fresh = await this.settingRepo.findOne({ where: { key: BOT_STATE_KEY } });
        return viewBotState(parseBotState(fresh?.value), new Date());
      } catch (e) {
        this.logger.warn(`Kiểm tra sự cố bot lỗi: ${(e as Error).message}`);
      }
    }
    return view;
  }

  private watchdogDue(state: BotState, now: Date, online: boolean): boolean {
    return (
      state.runs.some((r) => runStopReason(r, hbOf(state, agentKey(r)), now) != null) ||
      offlineAlerts(state, now).length > 0 ||
      missedSlotAlerts(state, now, online).length > 0 ||
      runDigestDue(state, now)
    );
  }

  /**
   * Trong `mutate`: sự cố lượt quét (lỗi / nhiều Page lỗi / dừng giữa chừng) KHÔNG báo ngay mà dồn vào khung gom 10 phút;
   * khung tới hạn thì thành 1 thông báo. Sự cố khác (offline, lỡ lịch, liên lạc lại) báo ngay. Trả các thông báo cần gửi.
   */
  private routeAlerts(s: BotState, alerts: BotAlert[], now: Date): BotAlert[] {
    addRunAlerts(s, alerts, now);
    const out = alerts.filter((a) => !isRunAlert(a));
    const digest = flushRunDigest(s, now);
    return digest ? [...out, digest] : out;
  }

  /**
   * "Báo sự cố bot" (xem fanpage-kpi-bot-watch.ts): đóng lượt đã dừng (quá 3 giờ / mất liên lạc), báo bot offline, báo lượt
   * lịch bị lỡ. Gọi bởi cron `fanpage-kpi-cron/bot-watchdog` (Uptime) và khi có người mở trang Báo cáo KPI.
   */
  async watchdog() {
    const { stopped, alerts } = await this.mutate((s, now) => {
      const stopped = closeStoppedRuns(s, now);
      const online = viewBotState(s, now).online;
      const alerts: BotAlert[] = [
        ...stopped.map((r) => stalledAlert(r, hbOf(s, agentKey(r)))),
        ...offlineAlerts(s, now),
        ...missedSlotAlerts(s, now, online),
      ];
      rememberAlerts(s, alerts);
      return { stopped: stopped.map((r) => ({ ...r })), alerts: this.routeAlerts(s, alerts, now) };
    });
    for (const r of stopped) await this.persistRun(r);
    await this.notifyBotAlerts(alerts);
    return { stoppedRuns: stopped.map((r) => r.id), alerts: alerts.map((a) => a.key) };
  }

  /** Báo sự cố bot cho người quản lý Báo cáo KPI Fanpage. Lỗi chỉ cảnh báo (phụ trợ). */
  private async notifyBotAlerts(alerts: BotAlert[]) {
    if (!alerts.length) return;
    try {
      if (!this.notifications?.isEnabled() || !this.userRepo) return;
      const managerIds = await this.alertRecipientIds();
      if (!managerIds.length) return;
      for (const a of alerts) {
        await this.notifications.emitNow({
          type: 'fanpage_kpi.bot_alert',
          actorId: null,
          entity: { type: 'fanpage', id: null },
          entityName: 'Bot KPI Fanpage',
          recipients: { fanpageKpi: { managerIds } },
          params: { kind: a.kind, ...a.params },
          dedupeSuffix: a.key.slice(0, 60),
        });
      }
    } catch (e) {
      this.logger.warn(`Báo sự cố bot lỗi: ${(e as Error).message}`);
    }
  }

  private failedPagesThreshold(): number {
    const n = Number(process.env.FANPAGE_KPI_ALERT_FAILED_PAGES);
    return Number.isInteger(n) && n > 0 ? n : DEFAULT_ALERT_FAILED_PAGES;
  }

  async requestScan(
    input: { mode: BotScanMode; date?: string; fanpageId?: number; pageName?: string; verify?: boolean; write?: 'replace' | 'merge' | 'missing' },
    user: BotUserRef | null,
  ) {
    try {
      const targets = await this.scanTargets(input);
      const requests = await this.mutate((s, now) =>
        queueScan(s, { ...input, requestedBy: user, ...(targets ? { targets } : {}) }, now),
      );
      return { request: requests[0], requests };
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

  // ===== Nhiều máy bot (VPS) - v1.1.9 =====

  private async readState(): Promise<BotState> {
    const row = await this.settingRepo.findOne({ where: { key: BOT_STATE_KEY } });
    return parseBotState(row?.value);
  }

  /** Page gán tay (fanpageId -> mã máy). Bảng chưa migrate / lỗi -> rỗng (chia tự động hết). */
  private async manualAssignments(): Promise<Map<number, string>> {
    try {
      const rows = await this.dataSource.getRepository(FanpageKpiBotPageAgent).find();
      return new Map(rows.map((r) => [Number(r.fanpageId), r.agentId]));
    } catch {
      return new Map();
    }
  }

  private async allPageIds(): Promise<number[]> {
    return this.kpi ? this.kpi.botPageIds() : [];
  }

  /**
   * Page máy `agentId` phải quét. null = quét tất cả (1 máy / bot cũ không gửi mã máy). Lỗi đọc -> null (an toàn: quét hết
   * còn hơn bỏ sót).
   */
  async pageScope(agentId: string | null | undefined, pageIds?: number[]): Promise<number[] | null> {
    const id = cleanAgentId(agentId);
    if (!id) return null;
    try {
      const [state, manual, ids] = await Promise.all([this.readState(), this.manualAssignments(), pageIds ? pageIds : this.allPageIds()]);
      const active = activeAgents(state, new Date()).filter((a) => a.id !== LEGACY_AGENT);
      return pagesOfAgent(id, ids, active, manual);
    } catch (e) {
      this.logger.warn(`Không tính được phần Page của máy ${id}: ${(e as Error).message}`);
      return null;
    }
  }

  /**
   * Máy nhận yêu cầu "Quét" từ web: 1 máy -> không chỉ định (như trước); nhiều máy -> mỗi máy 1 yêu cầu (quét phần của mình);
   * quét 1 Page -> đúng máy đang phụ trách Page đó.
   */
  private async scanTargets(input: { mode: BotScanMode; fanpageId?: number }): Promise<string[] | null> {
    const state = await this.readState();
    const active = activeAgents(state, new Date());
    if (active.length < 2) return null;
    if (input.mode === 'page' && input.fanpageId != null) {
      const real = active.filter((a) => a.id !== LEGACY_AGENT);
      const split = splitPages(await this.allPageIds(), real, await this.manualAssignments());
      const owner = split?.get(input.fanpageId);
      return owner ? [owner] : null;
    }
    return active.map((a) => a.id);
  }

  /**
   * Danh sách máy cho web: tên, máy, phiên bản, trạng thái, số Page đang phụ trách (+ số Page gán tay). Kèm cách chia hiện tại.
   */
  async agentsOverview(pageIds: number[]) {
    const state = await this.readState();
    const now = new Date();
    const view = viewBotState(state, now);
    const manual = await this.manualAssignments();
    const active = activeAgents(state, now).filter((a) => a.id !== LEGACY_AGENT);
    const split = splitPages(pageIds, active, manual);
    const count = new Map<string, number>();
    if (split) for (const a of split.values()) count.set(a, (count.get(a) ?? 0) + 1);
    const pageSet = new Set(pageIds);
    const manualCount = new Map<string, number>();
    for (const [p, a] of manual) if (pageSet.has(p)) manualCount.set(a, (manualCount.get(a) ?? 0) + 1);
    const lone = !split;
    return {
      /** auto = không có Page nào gán tay; manual = có Page gán tay. */
      mode: [...manual.keys()].some((p) => pageSet.has(p)) ? ('manual' as const) : ('auto' as const),
      split: !lone,
      agents: view.agents.map((a) => ({
        id: a.id,
        name: a.name,
        host: a.host,
        version: a.version,
        online: a.online,
        status: a.status,
        active: a.active,
        lastSeenAt: a.heartbeat.at,
        message: a.heartbeat.message ?? null,
        progress: a.heartbeat.progress ?? null,
        tabs: a.heartbeat.tabs ?? null,
        // v1.2.1: phiên Facebook của máy (hỏng -> Page dồn sang máy khác).
        fbStatus: a.heartbeat.facebook?.status ?? null,
        ignoreRam: a.heartbeat.ignoreRam ?? false,
        legacy: a.id === LEGACY_AGENT,
        // 1 máy đang làm việc -> máy đó quét tất cả.
        pageCount: lone ? (a.active ? pageIds.length : 0) : (count.get(a.id) ?? 0),
        manualCount: manualCount.get(a.id) ?? 0,
      })),
      /** Page -> máy đang phụ trách (chỉ khi có từ 2 máy) + Page gán tay. */
      assignments: split ? Object.fromEntries([...split.entries()].map(([p, a]) => [String(p), a])) : {},
      manual: Object.fromEntries([...manual.entries()].filter(([p]) => pageSet.has(p)).map(([p, a]) => [String(p), a])),
    };
  }

  /** Đổi tên máy từ web (Tool nhận tên mới ở lần liên lạc kế tiếp). */
  async renameAgent(agentId: string, rawName: string | null | undefined) {
    const name = cleanAgentName(rawName);
    const ok = await this.mutate((s, now) => renameAgent(s, agentId, name, now));
    try {
      const repo = this.dataSource.getRepository(FanpageKpiBotAgent);
      const exists = await repo.findOne({ where: { agentId } });
      if (exists) await repo.update({ agentId }, { name, nameUpdatedAt: new Date() });
      else if (ok) await repo.save(repo.create({ agentId, name, nameUpdatedAt: new Date() }));
      else throw new NotFoundException(`Không thấy máy ${agentId}`);
    } catch (e) {
      if (e instanceof NotFoundException) throw e;
      if (!ok) throw new NotFoundException(`Không thấy máy ${agentId}`);
      this.logger.warn(`Không ghi được tên máy ${agentId}: ${(e as Error).message}`);
    }
    return { id: agentId, name };
  }

  /** Bỏ 1 máy khỏi danh sách (VPS thôi dùng): Page gán tay cho máy đó trở về chia tự động. */
  async forgetAgent(agentId: string) {
    const ok = await this.mutate((s) => forgetAgent(s, agentId));
    if (!ok) throw new NotFoundException(`Không thấy máy ${agentId}`);
    try {
      await this.dataSource.getRepository(FanpageKpiBotPageAgent).delete({ agentId });
    } catch (e) {
      this.logger.warn(`Không xoá được Page gán cho máy ${agentId}: ${(e as Error).message}`);
    }
    return { ok: true };
  }

  /**
   * Gán Page cho máy: `agentId` = null -> Page về chia tự động. Máy phải có trong danh sách. Cần migration CreateFanpageKpiBotAgents.
   */
  async assignPages(items: Array<{ fanpageId: number; agentId: string | null }>) {
    const state = await this.readState();
    for (const it of items)
      if (it.agentId && !state.agents[it.agentId]) throw new BadRequestException(`Không thấy máy ${it.agentId}`);
    const repo = this.dataSource.getRepository(FanpageKpiBotPageAgent);
    await this.ensureAgentRows(state, items.map((i) => i.agentId).filter((a): a is string => !!a));
    const clear = items.filter((i) => !i.agentId).map((i) => i.fanpageId);
    if (clear.length) await repo.delete({ fanpageId: In(clear) });
    const set = items.filter((i) => i.agentId);
    if (set.length) await repo.save(set.map((i) => repo.create({ fanpageId: i.fanpageId, agentId: i.agentId! })));
    return this.agentsOverview(await this.allPageIds());
  }

  /** Máy có trong state nhưng chưa có dòng trong bảng (vd backend chạy migration sau khi bot đã liên lạc) -> tạo để khoá ngoại hợp lệ. */
  private async ensureAgentRows(state: BotState, ids: string[]) {
    const repo = this.dataSource.getRepository(FanpageKpiBotAgent);
    const uniq = [...new Set(ids)];
    if (!uniq.length) return;
    const have = new Set((await repo.find({ where: { agentId: In(uniq) }, select: ['agentId'] })).map((r) => r.agentId));
    const missing = uniq.filter((id) => !have.has(id));
    if (missing.length)
      await repo.save(
        missing.map((id) => {
          const hb = state.agents[id];
          return repo.create({ agentId: id, name: hb?.name ?? null, host: hb?.host ?? null, version: hb?.version ?? null, lastSeenAt: hb ? new Date(hb.at) : null });
        }),
      );
  }

  /**
   * Nút "Chia đều lại": gán tay lần lượt các Page cho các máy đang chạy (mỗi máy 1 phần bằng nhau, cố định). `auto` = true:
   * nút "Chia tự động" - bỏ hết gán tay, các máy tự chia theo số máy đang chạy.
   */
  async rebalance(auto: boolean) {
    const repo = this.dataSource.getRepository(FanpageKpiBotPageAgent);
    const ids = await this.allPageIds();
    if (auto) {
      await repo.clear();
      return this.agentsOverview(ids);
    }
    const state = await this.readState();
    const active = activeAgents(state, new Date()).filter((a) => a.id !== LEGACY_AGENT);
    if (active.length < 2) throw new BadRequestException('Cần ít nhất 2 máy (VPS) đang chạy Tool v1.1.9 để chia Page.');
    const plan = evenAssignments(ids, active);
    await this.ensureAgentRows(state, active.map((a) => a.id));
    await repo.clear();
    await repo.save([...plan.entries()].map(([fanpageId, agentId]) => repo.create({ fanpageId, agentId })));
    return this.agentsOverview(ids);
  }

  // ===== Phía bot (x-bot-secret) =====

  async heartbeat(input: Omit<BotHeartbeat, 'at'> & { claim?: boolean }) {
    const { claim, agentId: rawId, ...raw } = input;
    // Mã máy sai định dạng -> coi như bot cũ (1 máy), không làm hỏng heartbeat.
    const id = cleanAgentId(rawId);
    const hb: Omit<BotHeartbeat, 'at'> = { ...raw, ...(id ? { agentId: id } : {}) };
    let key = agentKey(hb);
    const { job, run, prevFb, stopped, alerts, agent, touch } = await this.mutate((s, now) => {
      key = resolveAgentKey(s, hb);
      const prev = hbOf(s, key);
      const prevFb = prev?.facebook?.status ?? null;
      // Bot (máy này) vừa liên lạc lại sau 1 quãng mất liên lạc: lượt lịch lỡ sẽ được bot chạy bù ngay, chưa kết luận "lỡ lịch".
      const justBack = !prev || now.getTime() - new Date(prev.at).getTime() > lostAfterMs(prev);
      const r = applyHeartbeat(s, hb, now, claim !== false);
      const cur = hbOf(s, key)!;
      const alerts: BotAlert[] = r.stopped.map((x) => stalledAlert(x, cur));
      // Đã báo "bot offline" -> máy đó liên lạc lại: báo đã hoạt động lại (1 lần) rồi quên mốc.
      const offlineHbAt = clearOfflineMark(s, key);
      if (offlineHbAt) {
        const k = key === LEGACY_AGENT ? `online:${offlineHbAt}` : `online:${key}:${offlineHbAt}`;
        alerts.push({ kind: 'online', key: k, agent: key, params: hostParam(cur) });
      }
      // Bot đang liên lạc (heartbeat đều đặn) -> đây là lúc kiểm tra lượt lịch bị lỡ, không cần cron.
      const missed = justBack ? [] : missedSlotAlerts(s, now, true);
      rememberAlerts(s, missed);
      alerts.push(...missed);
      // Ghi danh sách máy (bảng fanpage_kpi_bot_agents) khi máy mới / đổi tên / đổi bản / 10 phút 1 lần - không ghi mỗi heartbeat.
      const touch =
        key !== LEGACY_AGENT &&
        (!prev ||
          prev.name !== cur.name ||
          prev.version !== cur.version ||
          prev.host !== cur.host ||
          now.getTime() - new Date(prev.at).getTime() > 10 * 60 * 1000)
          ? { isNew: !prev, hb: { ...cur } }
          : null;
      return {
        job: r.job,
        run: r.job ? s.runs.find((x) => x.id === r.job!.id) : null,
        prevFb,
        stopped: r.stopped.map((x) => ({ ...x })),
        alerts: this.routeAlerts(s, alerts, now),
        agent: r.agent,
        touch,
      };
    });
    if (run) await this.persistRun(run);
    for (const x of stopped) await this.persistRun(x);
    const named = touch ? await this.saveAgent(key, touch.hb, touch.isNew) : null;
    const change = fbStatusChange(prevFb, hb.facebook?.status ?? null);
    if (change) void this.notifyBotAccount(change, { ...hb, host: hostParam({ ...hb, name: agent.name, at: '' }).host ?? hb.host });
    if (alerts.length) await this.notifyBotAlerts(alerts);
    const a = named ?? agent;
    return {
      job,
      serverTime: new Date().toISOString(),
      // v1.1.9: tên máy đã đồng bộ (web đổi tên -> Tool nhận tên mới ở lần liên lạc này).
      ...(key !== LEGACY_AGENT ? { agent: { id: a.id, name: a.name, ...(a.nameAt ? { nameAt: a.nameAt } : {}) } } : {}),
    };
  }

  /**
   * Ghi / cập nhật máy vào bảng `fanpage_kpi_bot_agents`. Máy mới (state chưa có, vd sau khi trạng thái bị xoá) mà bảng đã có tên
   * -> lấy lại tên đó cho máy. Phụ trợ: bảng chưa migrate / lỗi chỉ cảnh báo. Trả tên đã khôi phục (nếu có).
   */
  private async saveAgent(key: string, hb: BotHeartbeat, isNew: boolean): Promise<{ id: string; name: string | null; nameAt?: string } | null> {
    try {
      const repo = this.dataSource.getRepository(FanpageKpiBotAgent);
      const row = await repo.findOne({ where: { agentId: key } });
      if (isNew && row?.name && !hb.name) {
        const nameAt = (row.nameUpdatedAt ?? new Date()).toISOString();
        await this.mutate((s) => {
          const a = s.agents[key];
          if (a && !a.name) Object.assign(a, { name: row.name, nameAt });
        });
        await repo.update({ agentId: key }, { host: hb.host ?? null, version: hb.version ?? null, lastSeenAt: new Date(hb.at) });
        return { id: key, name: row.name, nameAt };
      }
      await repo.save(
        repo.create({
          agentId: key,
          name: hb.name ?? null,
          nameUpdatedAt: hb.nameAt ? new Date(hb.nameAt) : null,
          host: hb.host?.slice(0, 100) ?? null,
          version: hb.version?.slice(0, 20) ?? null,
          lastSeenAt: new Date(hb.at),
        }),
      );
    } catch (e) {
      this.logger.warn(`Không ghi được máy bot ${key}: ${(e as Error).message}`);
    }
    return null;
  }

  /**
   * Báo NGAY cho người quản lý Báo cáo KPI Fanpage khi tài khoản Facebook của bot hỏng (đăng xuất / bắt xác minh) hoặc
   * hoạt động lại. Chống trùng theo (trạng thái, lúc kiểm tra) -> bot gửi lại cùng kết quả không báo nhiều lần.
   */
  private async notifyBotAccount(status: string, hb: Omit<BotHeartbeat, 'at'>) {
    try {
      if (!this.notifications?.isEnabled() || !this.userRepo) return;
      const managerIds = await this.alertRecipientIds();
      if (!managerIds.length) return;
      await this.notifications.emitNow({
        type: 'fanpage_kpi.bot_account',
        actorId: null,
        entity: { type: 'fanpage', id: null },
        entityName: 'Bot KPI Fanpage',
        recipients: { fanpageKpi: { managerIds } },
        params: { fbStatus: status, ...(hb.host ? { host: String(hb.host).slice(0, 60) } : {}) },
        dedupeSuffix: `${status}:${hb.facebook?.checkedAt ?? new Date().toISOString().slice(0, 13)}`.slice(0, 60),
      });
    } catch (e) {
      this.logger.warn(`Báo trạng thái tài khoản Facebook của bot lỗi: ${(e as Error).message}`);
    }
  }

  /**
   * NGƯỜI NHẬN thông báo bot (tài khoản Facebook của bot + sự cố bot): CHỈ những người được chỉ định ở Báo cáo KPI Fanpage
   * > "Người nhận thông báo bot" (`settings.fanpage_kpi.alert_recipients`), còn đang hoạt động. Chưa chỉ định ai -> chỉ
   * Admin gốc (không gửi cho mọi người có quyền như trước).
   */
  private async alertRecipientIds(): Promise<number[]> {
    const { userIds } = await this.readAlertRecipients();
    const users = await this.userRepo!.find({ where: { isActive: true }, select: ['id', 'isRootAdmin'] });
    if (userIds.length) {
      const wanted = new Set(userIds);
      return users.filter((u) => wanted.has(u.id)).map((u) => u.id);
    }
    return users.filter((u) => u.isRootAdmin).map((u) => u.id);
  }

  private async readAlertRecipients(): Promise<{ userIds: number[] }> {
    try {
      const row = await this.settingRepo.findOne({ where: { key: ALERT_RECIPIENTS_KEY } });
      return parseAlertRecipients(row?.value);
    } catch {
      return { userIds: [] };
    }
  }

  /** Cài đặt người nhận + danh sách người dùng đang hoạt động để chọn (web, quyền fanpage_kpi.manage). */
  async getAlertRecipients() {
    const { userIds } = await this.readAlertRecipients();
    const users = this.userRepo
      ? await this.userRepo.find({ where: { isActive: true }, select: ['id', 'name', 'email', 'isRootAdmin'], order: { name: 'ASC' } })
      : [];
    return {
      userIds,
      /** Chưa chỉ định -> mặc định gửi Admin gốc. */
      defaultUserIds: users.filter((u) => u.isRootAdmin).map((u) => u.id),
      users: users.map((u) => ({ id: u.id, name: u.name, email: u.email ?? null, isRootAdmin: !!u.isRootAdmin })),
    };
  }

  async setAlertRecipients(userIds: number[]) {
    const clean = [...new Set(userIds.filter((n) => Number.isInteger(n) && n > 0))].slice(0, 50);
    await this.settingRepo.save({
      key: ALERT_RECIPIENTS_KEY,
      value: JSON.stringify({ userIds: clean }),
      description: 'Người nhận thông báo bot Báo cáo KPI Fanpage (tài khoản Facebook của bot, sự cố bot). Trống = chỉ Admin gốc.',
    });
    return this.getAlertRecipients();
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
      // Chỉ tỉnh dậy khi có yêu cầu MÁY NÀY nhận được (nhiều máy: yêu cầu của máy khác không đánh thức).
      const st = parseBotState(row?.value);
      const key = resolveAgentKey(st, { agentId: cleanAgentId(input.agentId) ?? undefined, host: input.host });
      const now = new Date();
      if (st.requests.some((r) => claimableBy(r, key, st, now))) return this.heartbeat(input);
    }
    return { job: null, serverTime: new Date().toISOString() };
  }

  async startRun(input: {
    source: BotRunSource;
    mode: BotRunMode;
    date?: string;
    agentId?: string;
    requestKey?: string;
  }) {
    const { agentId, ...rest } = input;
    const agent = cleanAgentId(agentId);
    const { id, run } = await this.mutate((s, now) => {
      const runId = startRun(s, { ...rest, ...(agent ? { agentId: agent } : {}) }, now);
      return { id: runId, run: s.runs.find((x) => x.id === runId) };
    });
    await this.persistRun(run);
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
    // Bot gửi lại báo kết thúc (timeout khi lần đầu vẫn đang xử lý / đã xong) -> chỉ xử lý 1 lần.
    const claim = await this.mutate((s, now) => claimFinish(s, id, now));
    if (claim === 'missing')
      throw new NotFoundException(`Không thấy lượt chạy ${id}`);
    if (claim === 'duplicate') return { ok: true, duplicate: true };
    try {
      return await this.processFinish(id, result);
    } catch (e) {
      await this.mutate((s) => releaseFinish(s, id)).catch(() => undefined);
      throw e;
    }
  }

  private async processFinish(
    id: string,
    result: Parameters<FanpageKpiBotControlService['finishRun']>[1],
  ) {
    // Page "không thấy video nào" khi phiên Facebook tốt = không có reel trong khoảng quét -> 0 clip / chưa có reel, không phải lỗi.
    result = await this.resolveEmptyPages(id, result);
    // Lịch sử chạy chỉ ghi HÀNH ĐỘNG ngắn gọn (nhật ký đầy đủ của bot vẫn ở "Chi tiết" > Nhật ký).
    result = { ...result, message: conciseRunMessage(result) };
    const { pages, logs, ...summary } = result;
    const { ok, run, hb } = await this.mutate((s, now) => ({
      ok: finishRun(s, id, summary, now),
      run: s.runs.find((x) => x.id === id),
      hb: (() => {
        const r = s.runs.find((x) => x.id === id);
        return r ? hbOf(s, agentKey(r)) : s.heartbeat;
      })(),
    }));
    if (!ok) throw new NotFoundException(`Không thấy lượt chạy ${id}`);
    await this.persistRun(run);
    if (pages || logs) await this.saveBotReport(id, { pages, logs });
    if (pages?.length) {
      const hidden = await this.savePageStates(pages);
      // Page vừa bị gắn "Nghi bị ẩn / đổi link" -> báo ngay (1 lần / Page / lần gắn).
      if (hidden.length)
        await this.notifyBotAlerts([
          {
            kind: 'page_hidden',
            key: `hidden:${hidden.map((h) => h.id).join(',')}:${new Date().toISOString().slice(0, 13)}`,
            params: { count: hidden.length, pages: hidden.map((h) => h.name).slice(0, 5).join(', ').slice(0, 200) },
          },
        ]);
    }
    // Sự cố của lượt này: dồn vào khung gom 10 phút (bot bù 10 Page mới = 10 lượt -> 1 thông báo).
    const problemPages = (pages ?? []).filter((p) => !p.ok && !p.noReels).map((p) => p.name);
    const alert = run ? runResultAlert(run, hb, this.failedPagesThreshold(), problemPages) : null;
    if (alert) {
      const due = await this.mutate((s, now) => this.routeAlerts(s, [alert], now));
      await this.notifyBotAlerts(due);
    }
    // Lượt tạm tính hôm nay (lượt tối) xong -> số bài đăng hôm nay đã mới: gửi nhắc "chưa đăng bài" ngay (tự thoát nếu chưa tới 17:00).
    if (run?.mode === 'today' && run.status === 'success') await this.runPostReminders();
    return { ok };
  }

  /**
   * Ghi dấu từng Page từ kết quả bot báo (Page mới chưa có reel / ngày reel đầu tiên) - để bot không kéo bù vô nghĩa.
   * Phụ trợ: bảng chưa migrate / lỗi ghi chỉ cảnh báo.
   */
  /** Page có clip trong 14 ngày gần đây (trong các id). Lỗi đọc -> rỗng (giữ cách cũ: ghi 0 clip). */
  private async recentClips(ids: number[]): Promise<Set<number>> {
    if (!ids.length) return new Set();
    try {
      const since = new Date(Date.now() - RECENT_CLIP_DAYS * 86400000 + 7 * 3600000).toISOString().slice(0, 10);
      const rows: Array<{ fid: number | string }> = await this.dataSource.query(
        `SELECT DISTINCT fanpage_id AS fid FROM fanpage_kpi_daily WHERE clip_count > 0 AND report_date >= ? AND fanpage_id IN (${ids.map(() => '?').join(',')})`,
        [since, ...ids],
      );
      return new Set(rows.map((r) => Number(r.fid)));
    } catch {
      return new Set();
    }
  }

  /** Page chưa từng có clip nào (trong các id). Lỗi đọc -> coi như đã có clip (an toàn: không đánh dấu chưa có reel). */
  private async neverHadClips(ids: number[]): Promise<Set<number>> {
    if (!ids.length) return new Set();
    try {
      const rows: Array<{ fid: number | string }> = await this.dataSource.query(
        `SELECT DISTINCT fanpage_id AS fid FROM fanpage_kpi_daily WHERE clip_count > 0 AND fanpage_id IN (${ids.map(() => '?').join(',')})`,
        ids,
      );
      const withClips = new Set(rows.map((r) => Number(r.fid)));
      return new Set(ids.filter((id) => !withClips.has(id)));
    } catch {
      return new Set();
    }
  }

  /**
   * Xem `resolveEmptyPages`: Page bot không thấy video nào (phiên tốt) -> ghi 0 clip cho các ngày của lượt (ngày đang có clip
   * vẫn được chặn ghi 0) hoặc đánh dấu chưa có reel; lượt chỉ "lỗi" vì các Page này thành thành công. Lỗi ghi -> giữ nguyên.
   */
  private async resolveEmptyPages<T extends Parameters<typeof resolveEmptyPages>[0] & { logs?: RunLogLine[] }>(runId: string, result: T): Promise<T> {
    if (!result.pages?.length || !result.pages.some((p) => !p.ok && EMPTY_LIST_RE.test(p.error ?? ''))) return result;
    try {
      const ids = result.pages.filter((p) => !p.ok).map((p) => Number(p.fanpageId));
      const r = resolveEmptyPages(result, await this.neverHadClips(ids), await this.recentClips(ids));
      const dates = (result.dates ?? []).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d));
      const failedFill = new Set<number>();
      if (this.kpi && r.zeroFill.length && dates.length) {
        // Chỉ ghi ngày CHƯA có dòng số liệu (ngày đã có giữ nguyên hoàn toàn: clip, follower).
        const have: Array<{ fid: number | string; d: string | Date }> = await this.dataSource.query(
          `SELECT fanpage_id AS fid, report_date AS d FROM fanpage_kpi_daily WHERE fanpage_id IN (${r.zeroFill.map(() => '?').join(',')}) AND report_date IN (${dates.map(() => '?').join(',')})`,
          [...r.zeroFill, ...dates],
        );
        const exists = new Set(have.map((x) => `${Number(x.fid)}:${toYmdStr(x.d)}`));
        for (const fanpageId of r.zeroFill) {
          for (const date of dates) {
            if (exists.has(`${fanpageId}:${date}`)) continue;
            try {
              await this.kpi.ingest({ date, pages: [{ fanpageId, clips: [] }], runId } as never);
            } catch (e) {
              failedFill.add(fanpageId);
              this.logger.warn(`Ghi 0 clip Page ${fanpageId} ngày ${date} lỗi: ${(e as Error).message}`);
            }
          }
        }
      }
      if (!this.kpi || failedFill.size) return result; // không ghi được -> giữ nguyên kết quả bot báo
      return { ...result, ...r.result };
    } catch (e) {
      this.logger.warn(`Xử lý Page không thấy video lỗi: ${(e as Error).message}`);
      return result;
    }
  }

  private async savePageStates(pages: RunBotPage[]): Promise<Array<{ id: number; name: string }>> {
    try {
      const repo = this.dataSource.getRepository(FanpageKpiPageState);
      const ids = [...new Set(pages.map((p) => Number(p.fanpageId)).filter((n) => Number.isInteger(n) && n > 0))];
      if (!ids.length) return [];
      const existing = new Map((await repo.find({ where: { fanpageId: In(ids) } })).map((r) => [Number(r.fanpageId), r]));
      // Page CHƯA TỪNG có clip nào: lỗi "không thấy video nào" = Page chưa có reel (bot nào cũng nhận ra được).
      const neverHadClips = await this.neverHadClips(ids);
      const next = nextPageStates(existing, pages, new Date(), neverHadClips);
      if (next.length) await repo.save(next.map((x) => repo.create(x)));
      // Page vừa chuyển sang "Nghi bị ẩn" ở lần ghi này.
      return next
        .filter((x) => x.suspectHiddenAt && !existing.get(x.fanpageId)?.suspectHiddenAt)
        .map((x) => ({ id: x.fanpageId, name: pages.find((p) => Number(p.fanpageId) === x.fanpageId)?.name ?? String(x.fanpageId) }));
    } catch (e) {
      this.logger.warn(`Không ghi được dấu Page (chưa có reel / reel đầu tiên): ${(e as Error).message}`);
      return [];
    }
  }

  private async runPostReminders() {
    if (!this.reminders) return;
    try {
      const r = await this.reminders.runDueReminders();
      if (r.pastCutoff)
        this.logger.log(`Nhắc Fanpage sau lượt quét tối: silent=${r.silentPageIds.length}, atRisk=${r.atRiskPageIds.length}, chưa quét=${r.unscannedPageIds.length}`);
    } catch (e) {
      this.logger.warn(`Nhắc Fanpage sau lượt quét tối lỗi: ${(e as Error).message}`);
    }
  }

  /** Ghi phần bot báo (từng Page + nhật ký) vào "Chi tiết" lượt quét. Lỗi chỉ bỏ qua (phụ trợ). Dọn log: xem cron. */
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
    } catch {
      // Bảng chưa migrate / lỗi ghi -> vẫn giữ kết quả tóm tắt ở lịch sử chạy.
    }
  }

  /** "Chi tiết" 1 lượt quét: tóm tắt (từ lịch sử chạy) + từng Page / số liệu trước-sau / nhật ký. */
  async getRunDetail(id: string) {
    const status = await this.getStatus();
    let run: BotRun | null = status.runs.find((r) => r.id === id) ?? null;
    if (!run) {
      const saved = await this.runRepo.findOne({ where: { id } }).catch(() => null);
      run = saved ? rowToRun(saved) : null;
    }
    const row = await this.runDetailRepo.findOne({ where: { runId: id } }).catch(() => null);
    if (!run && !row) throw new NotFoundException(`Không thấy lượt chạy ${id}`);
    return { run, details: row ? parseRunDetails(row.details) : null };
  }

  // ===== Lịch sử chạy: phân trang, xoá, dọn log =====

  async getRunLogSettings(): Promise<RunLogSettings> {
    const row = await this.settingRepo.findOne({ where: { key: RUN_LOG_SETTINGS_KEY } });
    return parseRunLogSettings(row?.value);
  }

  async updateRunLogSettings(patch: Partial<RunLogSettings>): Promise<RunLogSettings> {
    const next = { ...(await this.getRunLogSettings()), ...patch };
    await this.settingRepo.save({
      key: RUN_LOG_SETTINGS_KEY,
      value: JSON.stringify(next),
      description: 'Lịch sử bot Báo cáo KPI Fanpage: số ngày giữ + bật/tắt cron tự dọn log (mặc định tắt).',
    });
    return parseRunLogSettings(JSON.stringify(next));
  }

  /**
   * Lịch sử lượt quét, mới nhất trước, phân trang (mặc định 20 lượt/trang). Đọc bảng `fanpage_kpi_bot_runs`;
   * bảng chưa có (chưa chạy migration) -> dùng tạm 30 lượt trong `settings`.
   */
  async listRuns(query: { page?: number; limit?: number }) {
    const { page, limit, skip } = normalizePaging(query.page, query.limit);
    const settings = await this.getRunLogSettings();
    try {
      const [rows, total] = await this.runRepo.findAndCount({
        order: { startedAt: 'DESC', id: 'DESC' },
        skip,
        take: limit,
      });
      const now = new Date();
      const ids = rows.map((r) => r.id);
      const detailRows: FanpageKpiRunDetail[] = ids.length
        ? await this.runDetailRepo.find({ where: { runId: In(ids) }, select: ['runId'] }).catch(() => [])
        : [];
      const withDetails = new Set(detailRows.map((d) => d.runId));
      return {
        items: rows.map((r) => ({ ...rowToRun(r, now), hasDetails: withDetails.has(r.id) })),
        total,
        page,
        limit,
        settings,
      };
    } catch (err) {
      this.logger.warn(`Đọc bảng lịch sử lượt quét lỗi, dùng tạm settings: ${err instanceof Error ? err.message : String(err)}`);
      const runs = (await this.getStatus()).runs;
      return {
        items: runs.slice(skip, skip + limit).map((r) => ({ ...r, hasDetails: false })),
        total: runs.length,
        page,
        limit,
        settings,
      };
    }
  }

  /**
   * Xoá log lịch sử: 1 lượt (`id`), các lượt cũ hơn `olderThanDays` ngày, hoặc tất cả (`all`). Xoá cả "Chi tiết" của
   * các lượt đó và bỏ khỏi danh sách gần nhất trong `settings`. Lượt đang chạy KHÔNG bị xoá.
   */
  async deleteRuns(input: { id?: string; olderThanDays?: number; all?: boolean }) {
    const modes = [input.id != null, input.olderThanDays != null, input.all === true].filter(Boolean).length;
    if (modes !== 1) throw new BadRequestException('Chọn đúng 1 cách xoá: id, olderThanDays hoặc all=true');
    const cutoff = input.olderThanDays != null ? cutoffOf(input.olderThanDays) : null;

    // 1) Danh sách gần nhất trong settings (để thẻ Bot / "Lần chạy gần nhất" khớp).
    const removedFromState = await this.mutate((s) => {
      const keep = s.runs.filter((r) => {
        if (r.status === 'running') return true;
        if (input.id != null) return r.id !== input.id;
        if (cutoff) return new Date(r.startedAt).getTime() >= cutoff.getTime();
        return false;
      });
      const removed = s.runs.filter((r) => !keep.includes(r)).map((r) => r.id);
      s.runs = keep;
      return removed;
    });

    // 2) Bảng lịch sử + chi tiết.
    let ids: string[] = [];
    try {
      const where =
        input.id != null
          ? { id: input.id }
          : cutoff
            ? { startedAt: LessThan(cutoff) }
            : {};
      // Lượt còn đang chạy thật (chưa quá hạn treo) thì giữ lại.
      const isLive = (r: FanpageKpiBotRun) =>
        r.status === 'running' && Date.now() - new Date(r.startedAt).getTime() <= BOT_RUN_STALE_MS;
      const found = await this.runRepo.find({ where, select: ['id', 'status', 'startedAt'] });
      ids = found.filter((r) => !isLive(r)).map((r) => r.id);
      const liveIds = found.filter(isLive).map((r) => r.id);
      for (let i = 0; i < ids.length; i += 500) {
        const chunk = ids.slice(i, i + 500);
        await this.runRepo.delete({ id: In(chunk) });
        await this.runDetailRepo.delete({ runId: In(chunk) });
      }
      // "Chi tiết" mồ côi (lượt không còn trong lịch sử): cũ hơn mốc, hoặc toàn bộ khi xoá tất cả.
      if (cutoff) await this.runDetailRepo.delete({ createdAt: LessThan(cutoff) });
      if (input.all) await this.runDetailRepo.delete(liveIds.length ? { runId: Not(In(liveIds)) } : {});
    } catch (err) {
      this.logger.warn(`Xoá bảng lịch sử lượt quét lỗi: ${err instanceof Error ? err.message : String(err)}`);
    }
    const deleted = new Set([...ids, ...removedFromState]).size;
    if (input.id != null && !deleted) throw new NotFoundException(`Không thấy lượt chạy ${input.id} (hoặc lượt đang chạy)`);
    return { deleted, cutoff: cutoff?.toISOString() ?? null };
  }

  /**
   * Cron dọn log (mặc định TẮT): bật thì xoá các lượt cũ hơn `keepDays` ngày (mặc định 30 = giữ 1 tháng gần nhất).
   * Tắt -> không làm gì, trả `skipped`.
   */
  async cleanupByCron() {
    const settings = await this.getRunLogSettings();
    if (!settings.cleanupEnabled) return { skipped: true, reason: 'DISABLED', settings };
    const r = await this.deleteRuns({ olderThanDays: settings.keepDays });
    this.logger.log(`[Cron] Dọn log lịch sử bot KPI: xoá ${r.deleted} lượt cũ hơn ${settings.keepDays} ngày.`);
    return { skipped: false, ...r, settings };
  }
}
