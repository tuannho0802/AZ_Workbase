// AGENT chạy nền - cầu nối 2 chiều giữa máy chạy bot và web AZWorkbase (Vercel) + giao diện quản lý cục bộ:
//   1) Cứ POLL_SECONDS giây (mặc định 60s trong giờ làm việc, 15 phút ngoài giờ) gửi heartbeat -> web hiện "Bot: Online".
//   2) Admin bấm "Quét ngay" trên web -> heartbeat kế tiếp nhận lệnh -> bot quét và gửi số liệu.
//   1b) Chế độ liên lạc tuỳ chỉnh ở giao diện (POLL_MODE): định kỳ / CHỜ TÍN HIỆU từ web (long-poll, gần như tức thì) / tắt.
//   3) Tự quét theo lịch: còn ngày KPI đã chốt chưa gửi (mỗi ngày sau 9:00, hoặc máy tắt mấy hôm) -> tự chạy bù. Lỗi thì 60 phút sau thử lại.
//   3b) Tự kiểm tra bản mới trên GitHub Releases (tag bot-v*) mỗi UPDATE_CHECK_HOURS giờ; bản VPS tự cài đè (xem updater.mjs).
//   3c) Nút nguồn: tắt hẳn bot, KHÔNG tự chạy lại (cờ stopped.flag) cho tới khi bật bằng Start Menu > Bat bot.
//   4) Giao diện http://127.0.0.1:47890 (trùng cổng thì cổng kế tiếp): trạng thái, nhập địa chỉ API + secret, thử kết nối,
//      bật/tắt tự chạy khi khởi động máy, quét ngay, đăng nhập Facebook, xem nhật ký.
// Chưa cấu hình (thiếu địa chỉ API/secret) agent vẫn chạy để mở giao diện cho bạn nhập.
// Chạy:  npm run agent   (hoặc bấm đúp chay-bot.cmd; bộ cài thì tác vụ Windows tự chạy)
import './safe-console.mjs';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ApiError, createApi, normalizeApiUrl } from './api.mjs';
import { autostartSupported, getAutostart, setAutostart } from './autostart.mjs';
import { hasSession, openBrowser, SESSION_FILE } from './browser.mjs';
import { ACTIVE_ID, BAD_STATUSES, MANUAL_LOGIN_MARK, listSessions, promoteBackup, readSessionState, recordCheck, removeBackup, sessionSummary, setLabel } from './fb-sessions.mjs';
import { launchLoginInUserSession, loginArgs } from './user-session-launch.mjs';
import { startViewer, stopViewer, viewerFrame, viewerInfo, viewerInput, viewerOpen, viewerSave } from './fb-viewer.mjs';
import {
  acquireLock,
  lockHeld,
  config,
  DATA_DIR,
  DEFAULT_UPDATE_REPO,
  ENV_FILE,
  HOST,
  isVnWorkingHours,
  log,
  missingConfig,
  POLL_LIMITS,
  readState,
  releaseLock,
  todayLogFile,
  LOG_DIR,
  updateEnvFile,
  VERSION,
  writeState,
  ramGb,
  tabCapForRam,
} from './common.mjs';
import { clearAllLogs, pruneLogs } from './log-cleanup.mjs';
import { checkFacebookSession, NotLoggedInError } from './facebook.mjs';
import { addDays, kpiDateOf, kpiWindow } from './kpi-time.mjs';
import { HOW_TO_LOGIN, IS_INSTALLED, IS_LEGACY_WINDOWS, IS_SERVICE, MODE, ROOT, STOP_FLAG_FILE, UI_PORT_FILE } from './paths.mjs';
import { checkForUpdate, cleanupUpdateTask, compareVersions, downloadUpdate, launchInstaller } from './updater.mjs';
import { dateRange, describeUpdates, isBeforeKpiStart, planDates, runScan, sessionStatusText } from './run.mjs';
import { planPageBackfill } from './page-sync.mjs';
import { runFollowerWatch } from './follower-watch.mjs';
import { buildQueue, describeDates, mergeQueue, nextItem } from './coverage-queue.mjs';
import { CRASH_RETRY_MAX, enqueueCrashRetry, nextCrashRetry, removeCrashRetry } from './crash-retry.mjs';
import { dueSlot, fmtHHMM, nextSlotAt, nextWeeklyAt, parseHHMM, vnClock, WEEKDAY_LABEL, weeklyDue, weeklyScanDates, weekDatesOf } from './schedule.mjs';
import { startUiServer, UiError } from './ui-server.mjs';
import { adoptServerName, agentFields, cleanName, loadAgentIdentity, setAgentName } from './agent-id.mjs';
import { manualWindowInfo } from './manual-window.mjs';
/** v1.2.0: cửa sổ Chromium dùng tay (đăng nhập / lướt Facebook) đang mở -> tạm hoãn tự quét, không nhận lệnh quét. */
const manualOpen = () => !!manualWindowInfo();
const MANUAL_BUSY_MSG = 'Đang mở Chromium để dùng tay trên máy bot (đăng nhập / lướt Facebook) - bot tạm hoãn quét tới khi đóng cửa sổ.';

const RETRY_AFTER_FAIL_MS = 60 * 60 * 1000;
// v1.1.9 - CHẠY NHIỀU MÁY: mã + tên máy (A4, A12...) gửi web để web biết có mấy máy và chia Page cho từng máy.
let agentIdent = loadAgentIdentity({ host: HOST });
/** Phần Page của máy này do web chia: { count, total } (null = máy này quét tất cả - 1 máy / backend cũ). */
let fleet = null;
const agentLabel = () => (agentIdent.name ? `${agentIdent.name} (${HOST})` : HOST);
const noteScope = (sc) => {
  const next = sc && Number.isInteger(sc.count) && Number.isInteger(sc.total) && sc.count < sc.total ? { count: sc.count, total: sc.total } : null;
  if ((next?.count ?? null) !== (fleet?.count ?? null) || (next?.total ?? null) !== (fleet?.total ?? null))
    log(next ? `Web chia Page cho nhiều máy: máy này phụ trách ${next.count}/${next.total} Page.` : fleet ? 'Web không còn chia Page (chỉ còn 1 máy) - máy này quét tất cả Page.' : '');
  fleet = next;
};
/** Web trả tên máy đã đồng bộ (đổi ở web -> Tool nhận). */
const noteAgent = (a) => {
  const next = adoptServerName(agentIdent, a);
  if (!next) return;
  log(`Web đổi tên máy này thành "${next.name ?? '(không tên)'}".`);
  agentIdent = next;
};
const makeApi = () =>
  createApi(config.apiUrl, config.secret, {
    userAgent: `az-bot-kpi-fanpage/${VERSION} (${HOST})`,
    agentId: () => agentIdent.id,
    onScope: noteScope,
  });
let api = makeApi();

let progress = '';
/** v1.1.7: trạng thái quét song song của lượt đang chạy (giao diện bot hiện số tab / tab đang hoạt động). */
let scanState = null;
let stickyError = '';
let lastLoggedError = '';
let holdingLock = false;
let busy = false;
/** v1.0.8: người dùng bấm "Dừng quét" -> lượt đang chạy dừng trước Page kế tiếp. */
let stopRequested = false;
/** Sau khi dừng bằng tay: tạm KHÔNG tự quét (lịch + kéo bù) tới mốc này để kịp cập nhật / xử lý. */
let autoPausedUntil = 0;
const AUTO_PAUSE_MS = 15 * 60_000;
const autoPaused = () => Date.now() < autoPausedUntil;
let pendingLocal = null; // lệnh "Quét ngay" bấm từ giao diện cục bộ
let lastHeartbeat = { at: null, ok: null, error: '' };
let lastResult = null;
let loginProc = null;
let uiPort = null;
let currentRunId = null; // lượt quét đang chạy (để báo web khi bị tắt giữa chừng)
let stopping = false;
// Chờ tín hiệu: backend bản cũ không có /wait -> dùng định kỳ; bị cắt kết nối (vd Vercel giới hạn thời gian) -> tự giảm thời gian chờ.
let signalUnsupported = false;
let signalCap = null;
let waitAbort = null;
let lastContactError = false;
// Cập nhật phiên bản
let update = { checking: false, applying: false, checkedAt: null, latest: null, newer: false, error: '', message: '' };
let lastUpdateCheckMs = 0;
// Kết quả KIỂM TRA THẬT phiên Facebook gần nhất (v1.0.3) - đèn trạng thái + báo web dựa vào đây, không dựa file phiên.
let fbCheck = readState().fbCheck ?? null;
// ĐỒNG BỘ PAGE với web (v1.0.5): danh sách Page + ngày gần nhất có số liệu (từ heartbeat), kế hoạch kéo số liệu Page mới.
let pageSync = readState().pageSync ?? null; // { ids, count, at, source }
let pagePlan = null; // kết quả planPageBackfill gần nhất
const PAGE_LIST_FALLBACK_MS = 30 * 60 * 1000;
// HÀNG ĐỢI BÙ TỪNG PAGE (v1.0.6): Page mới thêm / còn thiếu ngày đã chốt -> quét lần lượt từng Page đúng các ngày nó thiếu.
let fillQueue = readState().fillQueue ?? [];
// v1.2.3: Page bị TẠM BỎ QUA vì trình duyệt sập / treo -> quét bù riêng từng Page (1 tab) sau ít phút, không quét lại cả lượt.
let crashRetry = readState().crashRetry ?? [];
const saveCrashRetry = () => writeState({ crashRetry });
/** Lượt chỉ "lỗi" vì các Page đã tạm bỏ qua (đã xếp quét bù) -> coi như xong, không lặp lại cả lượt sau 60 phút. */
const onlyDeferredFailed = (r) => !!r?.deferred?.length && (r.pagesFailed ?? []).every((n) => r.deferred.some((d) => d.name === n)) && (r.pagesOk ?? 0) > 0;
let coverageAt = 0;
let pagesChanged = true; // vừa chạy / danh sách Page đổi -> hỏi độ phủ ngay
const COVERAGE_REFRESH_MS = 30 * 60 * 1000;
// LỊCH 2 LƯỢT (v1.0.6): ngày lịch VN đã chạy xong từng lượt + lúc lỗi gần nhất (thử lại sau 60 phút).
const slotFailAt = {};
const schedCfg = () => ({ enabled: config.scheduleEnabled, morning: config.scheduleMorning, evening: config.scheduleEvening });
// TỔNG KẾT TUẦN (v1.2.0): mặc định 23:59 Chủ nhật quét lại T2 -> T7 (cập nhật, không ghi đè). Lỗi -> 60 phút sau thử lại.
const weeklyCfg = () => ({ enabled: config.scheduleEnabled, weekly: config.scheduleWeekly, weeklyDay: config.scheduleWeeklyDay });
let weeklyFailAt = 0;
let fbChecking = false;

// Ngủ có thể bị đánh thức (lưu cấu hình / bấm Quét ngay ở giao diện thì chạy ngay, không chờ hết chu kỳ).
let wakeUp = () => {};
const sleep = (ms) =>
  new Promise((resolve) => {
    const t = setTimeout(resolve, ms);
    wakeUp = () => {
      clearTimeout(t);
      resolve();
    };
  });
/** Đánh thức vòng lặp: thôi ngủ VÀ huỷ lượt đang chờ tín hiệu (để làm việc mới ngay). */
const wake = () => {
  wakeUp();
  waitAbort?.abort();
};

const pollSeconds = () => (isVnWorkingHours() ? config.pollSeconds : config.pollSecondsOffHours);
/** Đang dùng chế độ chờ tín hiệu? (ngoài giờ làm việc dùng chu kỳ ngoài giờ, trừ khi bật "cả ngày") */
const useSignal = () => config.pollMode === 'signal' && !signalUnsupported && (config.signalAllDay || isVnWorkingHours());
const signalWait = () => Math.min(config.signalWaitSeconds, signalCap ?? Infinity);
/** Đang quét (và có liên lạc với web) -> báo web theo chu kỳ "khi đang quét" (mặc định 30s) để theo dõi sát lượt quét. */
const scanningPoll = () => busy && config.pollMode !== 'off';
/** Chu kỳ báo web (giây) để web tính Online/Offline. */
const reportedPoll = () => (scanningPoll() ? config.runningPollSeconds : useSignal() ? signalWait() + 10 : pollSeconds());
/** Tiến độ lượt đang chạy, đọc từ dòng tiến độ ("Đang quét "X" (3/12)"). */
function progressCount() {
  if (!busy) return null;
  const m = /\((\d+)\/(\d+)\)/.exec(progress || '');
  return m ? { done: Number(m[1]), total: Number(m[2]) } : null;
}
const updateDue = () => config.autoUpdate && Date.now() - lastUpdateCheckMs >= config.updateCheckHours * 3600_000;
const msUntilUpdateCheck = () => (config.autoUpdate ? Math.max(0, lastUpdateCheckMs + config.updateCheckHours * 3600_000 - Date.now()) : Infinity);

/** Mốc lịch kế tiếp: lượt sáng / tối gần nhất chưa chạy (đã qua giờ mà chưa chạy -> ngay bây giờ). */
function nextScheduledAt(now = new Date()) {
  if (!config.scheduleEnabled || !hasSession()) return undefined;
  return nextAnyAt(now)?.toISOString();
}
/** Mốc gần nhất trong 2 lượt ngày + lượt tổng kết tuần. */
function nextAnyAt(now = new Date()) {
  const st = readState();
  const list = [nextSlotAt(now, schedCfg(), st.slotDone ?? {}), nextWeeklyAt(now, weeklyCfg(), st.weeklyDone ?? null)].filter(Boolean);
  return list.length ? new Date(Math.min(...list.map((d) => d.getTime()))) : null;
}
const msUntilNextSlot = (now = new Date()) => {
  const t = nextAnyAt(now);
  return t ? Math.max(0, t.getTime() - now.getTime()) : Infinity;
};

/** Trạng thái tài khoản Facebook gửi web (không có cookie; id tài khoản chỉ 4 số cuối). */
function facebookReport() {
  const sum = sessionSummary();
  const status = !hasSession() ? 'missing' : (fbCheck?.status ?? 'unknown');
  return {
    status,
    ...(fbCheck?.at ? { checkedAt: fbCheck.at } : {}),
    ...(fbCheck?.detail && status !== 'ok' ? { detail: String(fbCheck.detail).slice(0, 300) } : {}),
    ...(sum.activeAccount ? { account: sum.activeAccount } : {}),
    ...(sum.activeLabel ? { label: String(sum.activeLabel).slice(0, 60) } : {}),
    backups: sum.backups,
    healthyBackups: sum.healthyBackups,
  };
}

function hbPayload(status) {
  const msg = (progress || stickyError || (manualOpen() ? MANUAL_BUSY_MSG : '')).slice(0, 300);
  const next = nextScheduledAt();
  return {
    status,
    host: HOST,
    version: VERSION,
    pollSeconds: reportedPoll(),
    ...(msg ? { message: msg } : {}),
    ...(next ? { nextScheduledAt: next } : {}),
    facebook: facebookReport(),
    ...(pageSync?.ids ? { pageCount: pageSync.ids.length } : {}),
    // v1.0.7: mã lượt đang chạy -> web đóng ngay lượt "đang chạy" mà bot không còn chạy (tắt / khởi động lại giữa lượt).
    runTracking: true,
    activeRunId: currentRunId ?? null,
    ...(!holdingLock && lockHeld() ? { lockedElsewhere: true } : {}),
    ...(progressCount() ? { progress: progressCount() } : {}),
    // v1.1.9: mã / tên máy (nhiều VPS) + số tab thật sự dùng.
    ...agentFields(agentIdent),
    tabs: Math.max(1, Math.min(config.scanConcurrency, tabCapForRam())),
    ignoreRam: config.scanIgnoreRam,
    schedule: {
      enabled: config.scheduleEnabled,
      ...(config.scheduleMorning ? { morning: config.scheduleMorning } : {}),
      ...(config.scheduleEvening ? { evening: config.scheduleEvening } : {}),
      ...(config.scheduleWeekly ? { weekly: config.scheduleWeekly, weeklyDay: config.scheduleWeeklyDay } : {}),
    },
  };
}

/** Ngày KPI đã chốt mới nhất mà mọi Page đã được gửi (mốc chung để kéo số liệu cho Page mới). */
function pageBackfillEnd() {
  const st = readState();
  return st.lastSentFinal || addDays(kpiDateOf(new Date(), config.startHour), -1);
}

/**
 * Nhận danh sách Page từ web (kèm heartbeat, hoặc gọi /pages khi backend cũ). Ghi nhận Page mới / bị bỏ, lên kế hoạch kéo
 * số liệu những ngày gần nhất cho Page mới thêm / còn thiếu số liệu.
 */
function syncPages(info, source = 'heartbeat', { force = false } = {}) {
  if (!info || !Array.isArray(info.ids)) return;
  const st = readState();
  const known = pageSync?.ids;
  // force (người bấm "Kéo số liệu Page mới" ở web / giao diện bot): thử lại cả Page đã thử tới mốc này.
  const plan = planPageBackfill(info, { known, end: pageBackfillEnd(), days: config.backfillMaxDays, attempted: force ? {} : (st.pageBackfillAttempted ?? {}) });
  if (plan.newIds.length || plan.removedIds.length) pagesChanged = true;
  // v1.1.9 nhiều máy: Page "mới" / "bỏ" có thể chỉ là web chia lại Page giữa các máy.
  const split = Number.isInteger(info.total) || (known && fleet);
  if (plan.newIds.length) log(split ? `Máy này nhận thêm ${plan.newIds.length} Page (id ${plan.newIds.join(', ')}) - web chia lại Page giữa các máy / Page mới.` : `Web có thêm ${plan.newIds.length} Page mới (id ${plan.newIds.join(', ')}).`);
  if (plan.removedIds.length) log(split ? `${plan.removedIds.length} Page (id ${plan.removedIds.join(', ')}) chuyển cho máy khác quét / bị bỏ trên web.` : `Web bỏ ${plan.removedIds.length} Page (id ${plan.removedIds.join(', ')}) - không quét nữa.`);
  pagePlan = plan; // chỉ dùng khi backend chưa có /coverage (bản cũ)
  pageSync = { ids: info.ids.map(Number), count: info.ids.length, at: new Date().toISOString(), source, lastDates: info.lastDates ?? null };
  writeState({ pageSync: { ids: pageSync.ids, count: pageSync.count, at: pageSync.at, source } });
}

/**
 * Hỏi thẳng danh sách Page (/pages, kèm ngày gần nhất có số liệu từng Page nếu backend mới): khi heartbeat không kèm danh
 * sách (liên lạc đang tắt, backend cũ) - mỗi 30 phút - và trước khi kéo số liệu Page mới theo yêu cầu.
 */
async function syncPagesFallback({ force = false } = {}) {
  try {
    const pages = await api.listPages();
    const withDates = pages.some((p) => Object.prototype.hasOwnProperty.call(p, 'lastDate'));
    syncPages({ ids: pages.map((p) => p.id), ...(withDates ? { lastDates: Object.fromEntries(pages.map((p) => [String(p.id), p.lastDate ?? null])) } : {}) }, 'pages', { force });
  } catch (e) {
    log(`  ! Không lấy được danh sách Page từ web: ${e.message}`);
    if (pageSync) pageSync.at = new Date().toISOString();
  }
}
// DANH SÁCH PAGE đầy đủ (tên, link, ngày gần nhất) cho giao diện chọn quét 1 Page.
let pageList = { at: null, pages: [] };
async function loadPageList() {
  const pages = await api.listPages();
  pageList = { at: new Date().toISOString(), pages };
  const withDates = pages.some((p) => Object.prototype.hasOwnProperty.call(p, 'lastDate'));
  syncPages({ ids: pages.map((p) => p.id), ...(withDates ? { lastDates: Object.fromEntries(pages.map((p) => [String(p.id), p.lastDate ?? null])) } : {}) }, 'pages');
  return pageList;
}

// KIỂM TRA LẠI FOLLOWER + TUỔI PAGE lúc rảnh: hỏi web mỗi 60 phút, ngay sau mỗi lần tự kiểm tra phiên và sau mỗi lượt quét.
let watchAt = 0;
let watchUnsupported = false;
const WATCH_EVERY_MS = 60 * 60 * 1000;
const watchDue = () => !watchUnsupported && !BAD_STATUSES.has(fbCheck?.status) && Date.now() - watchAt > WATCH_EVERY_MS;
/** Trả true nếu đã mở Facebook kiểm tra (vòng lặp quay lại từ đầu). */
async function followerWatch() {
  watchAt = Date.now();
  let items;
  try {
    items = await api.followerWatch();
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) watchUnsupported = true; // backend bản cũ
    else log(`  ! Không lấy được danh sách Page cần kiểm tra lại follower: ${e.message}`);
    return false;
  }
  if (!items.length || !(holdingLock = acquireLock())) return false;
  busy = true;
  stopRequested = false;
  progress = 'Kiểm tra lại follower';
  const timer = config.pollMode === 'off' ? null : setInterval(() => beat('running').catch(() => {}), config.runningPollSeconds * 1000);
  const shouldStop = () => stopRequested || stopping;
  try {
    log(`Kiểm tra lại follower + tuổi Page lúc rảnh: ${items.length} Page (${items.filter((x) => x.reason === 'flag').length} Page nghi ngờ).`);
    const done = await runFollowerWatch({
      api,
      items,
      log,
      onSession: setFbCheck,
      onProgress: (m) => (progress = m),
      shouldStop,
      delay: async () => {
        const until = Date.now() + config.pageDelaySeconds * 1000;
        while (Date.now() < until && !shouldStop()) await new Promise((r) => setTimeout(r, 500));
      },
    });
    // Còn Page chưa kiểm tra -> 5 phút nữa làm tiếp (nhường lệnh quét / lịch ở giữa).
    if (done && items.length > done) watchAt = Date.now() - WATCH_EVERY_MS + 5 * 60_000;
  } catch (e) {
    log(`  ! Kiểm tra lại follower dừng: ${String(e.message).split('\n')[0]}`);
  } finally {
    if (timer) clearInterval(timer);
    progress = '';
    stopRequested = false;
    releaseLock();
    holdingLock = false;
    busy = false;
  }
  return true;
}

const pageSyncDue = () => !missingConfig().length && Date.now() - new Date(pageSync?.at ?? 0).getTime() > PAGE_LIST_FALLBACK_MS;

const saveQueue = () => writeState({ fillQueue: fillQueue.map(({ id, name, dates, end, source, failAt }) => ({ id, name, dates, end, source, failAt: failAt ?? 0 })) });

/**
 * Hỏi web ĐỘ PHỦ (Page nào thiếu ngày đã chốt nào, tính từ ngày cũ nhất trong Workbase) rồi xếp hàng đợi bù từng Page.
 *  - auto (mỗi 30 phút / khi danh sách Page đổi): thay các mục tự động cũ; Page đã thử tới mốc này thì bỏ qua.
 *  - manual / web (bấm nút): thử lại cả Page đã thử; from/to = khoảng ngày người dùng chọn ("Bù Page chưa chốt").
 * Backend cũ chưa có /coverage -> dùng kế hoạch theo ngày gần nhất từng Page (planPageBackfill).
 */
async function refreshCoverage({ from, to, force = false, source = 'auto' } = {}) {
  if (missingConfig().length) return [];
  coverageAt = Date.now();
  pagesChanged = false;
  let items;
  try {
    const cov = await api.coverage({ from, to, days: config.backfillMaxDays });
    items = buildQueue(cov, { attempted: force ? {} : (readState().fillAttempted ?? {}), force, source });
  } catch (e) {
    if (!(e instanceof ApiError && e.status === 404)) {
      log(`  ! Không lấy được độ phủ số liệu từ web: ${e.message}`);
      return [];
    }
    // Backend cũ: dựa vào ngày gần nhất có số liệu từng Page.
    await syncPagesFallback({ force });
    const plan = pagePlan;
    const end = pageBackfillEnd();
    items = (plan?.pageIds ?? []).map((id) => {
      const dates = [];
      for (let d = plan.perPage[id]; d <= end; d = addDays(d, 1)) dates.push(d);
      return { id, name: `Page ${id}`, dates, end, source };
    });
  }
  const before = fillQueue.map((q) => `${q.id}:${q.dates.length}`).join(',');
  if (source === 'auto') fillQueue = fillQueue.filter((q) => q.source !== 'auto');
  fillQueue = mergeQueue(fillQueue, items);
  saveQueue();
  if (fillQueue.map((q) => `${q.id}:${q.dates.length}`).join(',') !== before && items.length)
    log(
      `Hàng đợi bù số liệu: ${items.length} Page ${source === 'auto' ? '' : '(theo yêu cầu) '}còn thiếu ngày đã chốt - ` +
        items
          .slice(0, 5)
          .map((q) => `${q.name} (${describeDates(q.dates)})`)
          .join('; ') +
        (items.length > 5 ? `; … +${items.length - 5}` : '') +
        (source === 'auto' && !config.newPageBackfill ? '. Đang TẮT tự bù - bấm "Kéo số liệu Page mới ngay".' : '. Bot bù lần lượt từng Page khi rảnh.'),
    );
  return items;
}
const coverageDue = () => config.newPageBackfill && !missingConfig().length && (pagesChanged || Date.now() - coverageAt > COVERAGE_REFRESH_MS);

/** Bù 1 Page trong hàng đợi: quét riêng Page đó cho đúng các ngày nó thiếu. */
async function runFillItem(item, runId) {
  const r = await execute({ mode: 'newpages', dates: item.dates, pageIds: [item.id], pageName: item.name, source: item.source === 'auto' ? 'schedule' : 'manual', runId });
  const pr = (r.pages ?? []).find((p) => Number(p.fanpageId) === Number(item.id));
  if (r.stopped) {
    // Dừng bằng tay: giữ nguyên trong hàng đợi (không tính lỗi), bù tiếp khi hết tạm dừng.
    saveQueue();
    return r;
  }
  if (pr && (pr.ok || pr.skipped || pr.noReels)) {
    fillQueue = fillQueue.filter((q) => q.id !== item.id);
    if (item.source === 'auto') writeState({ fillAttempted: { ...(readState().fillAttempted ?? {}), [item.id]: item.end } });
  } else if (!pr && r.status === 'success') {
    // Page không còn trên web (đã lưu trữ) -> bỏ khỏi hàng đợi.
    fillQueue = fillQueue.filter((q) => q.id !== item.id);
  } else {
    const q = fillQueue.find((x) => x.id === item.id);
    if (q) q.failAt = Date.now();
    log(`  "${item.name}" chưa bù được, 60 phút nữa thử lại.`);
  }
  saveQueue();
  return r;
}

/** v1.2.3: quét bù 1 Page bị bỏ qua vì trình duyệt sập (1 tab). Sập tiếp -> execute() tự xếp lại với số lần thử +1. */
async function runCrashRetry(item) {
  crashRetry = removeCrashRetry(crashRetry, item);
  saveCrashRetry();
  log(`Quét bù "${item.name}" (bị bỏ qua vì ${item.reason || 'trình duyệt sập'}), lần ${item.attempts}/${CRASH_RETRY_MAX}, 1 tab.`);
  const r = await execute({
    mode: item.mode,
    dates: item.dates,
    pageIds: [item.id],
    pageName: item.name,
    source: 'schedule',
    maxTabs: 1,
    retryAttempt: item.attempts,
  });
  if (r.stopped) {
    // Dừng bằng tay -> trả lại hàng đợi (không tính 1 lần thử), chạy tiếp khi hết tạm dừng.
    crashRetry = [...removeCrashRetry(crashRetry, item), { ...item, notBefore: Date.now() }];
    saveCrashRetry();
  }
  return r;
}

/** Yêu cầu "Kéo số liệu Page mới" từ web: xếp hàng đợi rồi báo lượt web xong ngay (từng Page chạy lượt riêng). */
async function queueFromWeb(runId) {
  const items = await refreshCoverage({ force: true, source: 'web' });
  const message = items.length
    ? `Đã xếp ${items.length} Page còn thiếu ngày vào hàng đợi bù (bot quét lần lượt từng Page): ${items
        .slice(0, 8)
        .map((q) => q.name)
        .join(', ')}${items.length > 8 ? ', …' : ''}.`
    : 'Mọi Page đã có đủ số liệu đã chốt từ mốc cũ nhất trong Workbase - không có Page cần bù.';
  log(message);
  if (runId) await api.finishRun(runId, { status: 'success', message, dates: [], pagesOk: 0, pagesFailed: [] }).catch(() => {});
}

/** Lượt chính theo lịch: sáng = chốt ngày hôm qua (+ ngày còn thiếu), tối = tạm tính hôm nay. */
async function runSlot(slot) {
  const day = vnClock().date;
  // v1.1.6: lượt tối = tạm tính hôm nay + CHỐT các ngày còn thiếu (vd lượt sáng chạy trước giờ bắt đầu ngày KPI).
  const r = await execute({ mode: slot === 'morning' ? 'morning' : 'evening', source: 'schedule' });
  if (r.stopped) {
    log(`Lượt ${slot === 'morning' ? 'sáng' : 'tối'} đã dừng bằng tay - chạy lại sau khi hết tạm dừng tự quét.`);
    return r;
  }
  const ok =
    onlyDeferredFailed(r) || (slot === 'morning' ? r.status === 'success' && !planDates({ mode: 'catchup' }).finals.length : r.status === 'success');
  if (ok) {
    writeState({ slotDone: { ...(readState().slotDone ?? {}), [slot]: day } });
    delete slotFailAt[slot];
  } else {
    slotFailAt[slot] = Date.now();
    log(`Lượt ${slot === 'morning' ? 'sáng' : 'tối'} chưa xong (xem lỗi ở trên), 60 phút nữa thử lại.`);
  }
  pagesChanged = true; // sau lượt chính, xem lại Page nào còn thiếu
  return r;
}

/**
 * TỔNG KẾT TUẦN theo lịch (v1.2.0): quét lại T2 -> T7 của tuần (từng Page lần lượt), gửi chế độ cập nhật (không ghi đè),
 * web ghi nhận reel / bài viết nào được cập nhật. Xong -> nhớ mốc (state.weeklyDone) để không chạy lại.
 */
async function runWeekly(cycle) {
  const dates = weeklyScanDates(cycle, kpiDateOf(new Date(), config.startHour));
  if (!dates.length) {
    writeState({ weeklyDone: cycle });
    return { status: 'success', message: 'Tuần chưa có ngày KPI nào để tổng kết' };
  }
  const r = await execute({ mode: 'weekly', dates, source: 'schedule' });
  if (r.stopped) {
    log('Tổng kết tuần đã dừng bằng tay - chạy lại sau khi hết tạm dừng tự quét.');
    return r;
  }
  // v1.2.3: chỉ còn Page bị bỏ qua vì trình duyệt sập (đã xếp quét bù riêng) -> tuần coi như xong, KHÔNG quét lại cả tuần.
  if (r.status === 'success' || onlyDeferredFailed(r)) {
    writeState({ weeklyDone: cycle });
    weeklyFailAt = 0;
  } else {
    weeklyFailAt = Date.now();
    log('Tổng kết tuần chưa xong (xem lỗi ở trên), 60 phút nữa thử lại.');
  }
  return r;
}

/**
 * Ghi kết quả kiểm tra phiên đang dùng. Trạng thái ĐỔI (vd ok -> bị bắt xác minh) -> báo web NGAY (không đợi chu kỳ liên lạc)
 * để trang Báo cáo KPI Fanpage hiện cảnh báo + gửi thông báo cho người quản lý.
 */
function setFbCheck(chk) {
  if (!chk?.status) return;
  const prev = fbCheck?.status;
  fbCheck = { status: chk.status, detail: chk.detail ?? '', at: chk.at ?? new Date().toISOString(), accountId: chk.accountId ?? null };
  writeState({ fbCheck });
  if (BAD_STATUSES.has(chk.status)) stickyError = `Tài khoản Facebook của bot ${sessionStatusText(chk.status)}: ${chk.detail}. Mở Chromium trong giao diện bot ("Mở Chromium" / "Đăng nhập lại từ đầu") để đăng nhập / xác minh lại, hoặc đổi phiên dự phòng.`;
  else if (chk.status === 'ok' && /^Tài khoản Facebook của bot|^Facebook đã đăng xuất|^Chưa đăng nhập Facebook/.test(stickyError)) stickyError = '';
  if (prev !== chk.status) {
    log(`Trạng thái tài khoản Facebook: ${sessionStatusText(prev ?? 'unknown')} -> ${sessionStatusText(chk.status)}${chk.detail ? ` (${chk.detail})` : ''}.`);
    if (!missingConfig().length) void api.heartbeat({ ...hbPayload(busy ? 'running' : 'idle'), claim: false }).catch(() => {});
  }
}

/** Kiểm tra thật 1 phiên (mở Facebook ẩn bằng phiên đó). id = 'active' cập nhật trạng thái báo web. */
async function checkSessionNow(id = ACTIVE_ID) {
  if (!readSessionState(id)) {
    const chk = { status: 'missing', detail: 'Chưa có phiên đăng nhập', at: new Date().toISOString() };
    if (id === ACTIVE_ID) setFbCheck(chk);
    return chk;
  }
  const b = await openBrowser({ headless: true, sessionId: id });
  let chk;
  try {
    chk = await checkFacebookSession(b.page);
  } finally {
    await b.close();
  }
  recordCheck(id, chk);
  if (id === ACTIVE_ID) setFbCheck(chk);
  return chk;
}

/** Tự kiểm tra định kỳ (khi rảnh, mỗi FB_CHECK_HOURS giờ). */
/** Phiên vừa được lưu lại (cửa sổ đăng nhập / trình duyệt xem) sau lần kiểm tra gần nhất -> kiểm tra lại ngay. */
const sessionChangedSinceCheck = () => {
  const t = fileTime(MANUAL_LOGIN_MARK);
  return !!t && (!fbCheck?.at || new Date(t).getTime() > new Date(fbCheck.at).getTime());
};
const fbCheckDue = () =>
  hasSession() &&
  !busy &&
  !viewerOpen() &&
  !manualOpen() &&
  !fbChecking &&
  (sessionChangedSinceCheck() || (config.fbCheckHours > 0 && Date.now() - new Date(fbCheck?.at ?? 0).getTime() >= config.fbCheckHours * 3600_000));
async function periodicFbCheck() {
  if (!(holdingLock = acquireLock())) return; // đang có lượt quét khác (tiến trình khác) -> để lần sau
  fbChecking = true;
  try {
    const chk = await checkSessionNow(ACTIVE_ID);
    watchAt = 0; // rảnh: kiểm tra phiên xong thì kiểm tra lại follower đột biến + tuổi Page
    log(`Tự kiểm tra phiên Facebook: ${sessionStatusText(chk.status)}${chk.detail ? ` - ${chk.detail}` : ''}.`);
  } catch (e) {
    log(`  ! Tự kiểm tra phiên Facebook lỗi: ${e.message}`);
    fbCheck = { ...(fbCheck ?? {}), at: new Date().toISOString() }; // không thử lại liên tục
  } finally {
    fbChecking = false;
    releaseLock();
    holdingLock = false;
  }
}

/** Kết quả 1 lần liên lạc: danh sách Page (phần của máy này khi nhiều máy) + tên máy đã đồng bộ. */
function noteContact(r) {
  if (r?.agent) noteAgent(r.agent);
  if (r?.pages) {
    syncPages(r.pages);
    noteScope(Number.isInteger(r.pages.total) ? { count: r.pages.count ?? r.pages.ids?.length, total: r.pages.total } : null);
  }
}

async function beat(status) {
  try {
    const r = await api.heartbeat(hbPayload(status));
    lastHeartbeat = { at: new Date().toISOString(), ok: true, error: '' };
    noteContact(r);
    return r;
  } catch (e) {
    lastHeartbeat = { at: new Date().toISOString(), ok: false, error: String(e.message) };
    throw e;
  }
}

const SOURCE_LABEL = { web: 'Admin bấm "Quét ngay" trên web', schedule: 'theo lịch', manual: 'bấm "Quét ngay" ở giao diện trên máy bot' };

async function execute({ mode, date, dates, pageIds, pageName, verify = false, write, source, runId, maxTabs = null, retryAttempt = 0 }) {
  if (!(holdingLock = acquireLock())) {
    const message = 'Bot đang bận (đang có 1 lượt quét khác chạy trên máy này).';
    log(message);
    if (runId) await api.finishRun(runId, { status: 'failed', message }).catch(() => {});
    return { status: 'failed', message };
  }
  busy = true;
  if (viewerOpen()) await stopViewer({ reason: 'bắt đầu lượt quét', log });
  const pageNames = pageName ? ` "${pageName}"` : pageIds?.length ? ` cho ${pageIds.length} Page` : '';
  const label =
    mode === 'weekly'
      ? `TỔNG KẾT TUẦN: quét lại ${dates?.length ?? 0} ngày ${describeDates(dates ?? [])} (cập nhật, không ghi đè)`
      : mode === 'page'
      ? `${verify ? 'xác minh nghi ngờ + quét đè' : 'quét riêng'} Page${pageNames}${dates?.length ? ` (${describeDates(dates)})` : ' (hôm qua + hôm nay)'}`
      : mode === 'morning'
      ? isBeforeKpiStart(new Date(), config.startHour)
        ? `quét sáng SỚM (trước ${String(config.startHour).padStart(2, '0')}:00): tạm tính ngày ${kpiDateOf(new Date(), config.startHour)} tới giờ này (+ ngày đã chốt còn thiếu) - lượt tối tự chốt lại`
        : `quét sáng: chốt ngày ${addDays(kpiDateOf(new Date(), config.startHour), -1)} (+ ngày đã chốt còn thiếu)`
      : mode === 'evening'
      ? `quét tối: tạm tính hôm nay${planDates({ mode: 'evening' }).finals.length ? ` + chốt ${planDates({ mode: 'evening' }).finals.join(', ')}` : ''}`
      : mode === 'newpages'
      ? `bù số liệu Page${pageNames} (${describeDates(dates)})`
      : mode === 'range'
        ? `quét lại ${dates?.length} ngày ${dates?.[0]} -> ${dates?.[dates.length - 1]}`
        : mode === 'date'
      ? `quét lại ngày ${date}`
      : mode === 'backfill'
        ? `quét bù số liệu reel (cảm xúc / bình luận / chia sẻ) ngày ${date}`
        : mode === 'today'
          ? 'quét tạm tính hôm nay'
          : 'quét các ngày đã chốt còn thiếu';
  log(`== Bắt đầu ${label} (${SOURCE_LABEL[source] || source}) ==`);
  progress = 'Đang chuẩn bị quét';
  // Đang quét: báo web theo chu kỳ "khi đang quét" (RUNNING_POLL_SECONDS, mặc định 30s; chế độ tắt liên lạc thì không báo).
  const timer = config.pollMode === 'off' ? null : setInterval(() => beat('running').catch(() => {}), config.runningPollSeconds * 1000);
  const startedAt = new Date().toISOString();
  // Nhật ký RIÊNG của lượt này (gửi lên web làm "Chi tiết" lượt quét) + vẫn ghi file log như cũ.
  const runLogs = [];
  const runLog = (m) => {
    runLogs.push({ at: new Date().toISOString(), msg: String(m).slice(0, 500) });
    log(m);
  };
  const report = { pages: [] };
  let result;
  try {
    const runDate = date ?? dates?.[0];
    if (!runId) runId = await api.startRun({ source: source === 'schedule' ? 'schedule' : 'manual', mode: mode === 'morning' ? 'catchup' : mode === 'evening' ? 'today' : mode, ...(runDate ? { date: runDate } : {}) }).catch(() => null);
    currentRunId = runId;
    if (config.pollMode !== 'off') void beat('running').catch(() => {}); // báo web ngay: đang chạy lượt nào, chu kỳ ngắn
    runLog(`Bắt đầu ${label} (${SOURCE_LABEL[source] || source}) trên máy ${agentLabel()}, bot v${VERSION}${fleet ? ` - máy này phụ trách ${fleet.count}/${fleet.total} Page` : ''}`);
    stopRequested = false;
    result = await runScan({ api, mode, date, dates, pageIds, verify, ...(write ? { write } : {}), ...(maxTabs ? { maxTabs } : {}), runId, log: runLog, onProgress: (m) => (progress = m), onScanState: (st) => (scanState = st), report, onSession: setFbCheck, shouldStop: () => stopRequested || stopping });
    stickyError = '';
    // v1.1.6: nhớ kết quả Tổng kết tuần gần nhất (giao diện bot hiện ở khung "Tổng kết tuần").
    if (mode === 'weekly') writeState({ lastWeekly: { at: new Date().toISOString(), status: result.status, message: String(result.message ?? '').slice(0, 500), dates: dates ?? [], source } });
    if (runId) await api.finishRun(runId, { ...result, logs: runLogs }).catch((e) => log(`  ! Không báo được kết quả lên web: ${e.message}`));
  } catch (e) {
    const message = e instanceof NotLoggedInError ? e.message : String(e.message).slice(0, 900);
    runLog(`LỖI: ${message}`);
    if (e instanceof NotLoggedInError) {
      if (fbCheck?.status === 'ok' || !fbCheck) setFbCheck({ status: e.kind ?? 'logged_out', detail: message, at: new Date().toISOString() });
      stickyError = `Tài khoản Facebook của bot ${sessionStatusText(e.kind ?? 'logged_out')} - lượt quét DỪNG, không ghi số liệu. Mở Chromium trong giao diện bot ("Mở Chromium" / "Đăng nhập lại từ đầu") để đăng nhập / xác minh lại, hoặc đổi phiên dự phòng.`;
    }
    if (runId) await api.finishRun(runId, { status: 'failed', message, pages: report.pages, logs: runLogs }).catch(() => {});
    result = { status: 'failed', message };
  } finally {
    if (timer) clearInterval(timer);
    currentRunId = null;
    progress = '';
    scanState = null;
    stopRequested = false;
    releaseLock();
    holdingLock = false;
    busy = false;
  }
  watchAt = 0; // sau mỗi lượt quét: có Page follower đột biến thì kiểm tra lại khi rảnh
  if (result?.deferred?.length) {
    const { queue, givenUp } = enqueueCrashRetry(crashRetry, result.deferred, { mode, dates: result.dates ?? dates ?? (date ? [date] : []), attempt: retryAttempt });
    crashRetry = queue;
    saveCrashRetry();
    const queued = result.deferred.filter((d) => !givenUp.some((g) => g.id === Number(d.id)));
    if (queued.length) log(`Xếp ${queued.length} Page bị bỏ qua vào hàng đợi quét bù (1 tab, ~${15 * (retryAttempt + 1)} phút nữa): ${queued.map((d) => d.name).join(', ')}.`);
    if (givenUp.length) log(`  ! Đã quét bù ${CRASH_RETRY_MAX} lần vẫn sập: ${givenUp.map((g) => g.name).join(', ')} - bỏ khỏi hàng đợi (lượt lịch sau tự bù ngày còn thiếu). Nên kiểm tra RAM máy / Page này.`);
  }
  lastResult = { startedAt, finishedAt: new Date().toISOString(), source, mode, date, ...result };
  return result;
}

function logErrorOnce(msg) {
  if (msg !== lastLoggedError) log(msg);
  lastLoggedError = msg;
}

const POLL_MODE_LABEL = { interval: 'định kỳ', signal: 'chờ tín hiệu từ web', off: 'TẮT liên lạc (chỉ tự quét theo lịch)' };

function describeContact() {
  if (config.pollMode === 'off') return 'Liên lạc với web: TẮT (không nhận lệnh Quét từ web, web hiện Offline; vẫn tự quét theo lịch).';
  const interval = `định kỳ ${config.pollSeconds}s (giờ làm việc) / ${config.pollSecondsOffHours}s (ngoài giờ)`;
  if (config.pollMode === 'signal')
    return `Liên lạc với web: CHỜ TÍN HIỆU (giữ kết nối tối đa ${config.signalWaitSeconds}s, có lệnh là chạy ngay)${config.signalAllDay ? ' cả ngày' : `, ngoài giờ làm việc ${config.pollSecondsOffHours}s/lần`}; khi đang quét ${config.runningPollSeconds}s/lần.`;
  return `Liên lạc với web: ${interval}; khi đang quét ${config.runningPollSeconds}s/lần.`;
}

/** 1 lần liên lạc với web theo chế độ đang chọn. Trả `job` (lệnh quét từ web) hoặc null. */
async function contactWeb() {
  // v1.2.0: đang mở Chromium dùng tay -> chỉ báo Online, KHÔNG nhận lệnh quét (lệnh giữ ở web, đóng cửa sổ là bot nhận).
  if (manualOpen()) {
    const r = await api.heartbeat({ ...hbPayload('idle'), claim: false });
    lastHeartbeat = { at: new Date().toISOString(), ok: true, error: '' };
    noteContact(r);
    return null;
  }
  if (!useSignal()) return (await beat('idle')).job;
  waitAbort = new AbortController();
  try {
    const r = await api.wait(hbPayload('idle'), signalWait(), waitAbort.signal);
    lastHeartbeat = { at: new Date().toISOString(), ok: true, error: '' };
    noteContact(r);
    return r.job ?? null;
  } catch (e) {
    if (e instanceof ApiError && e.status === 0) return null; // tự huỷ (có việc mới) - không phải lỗi
    if (e instanceof ApiError && e.status === 404 && /Cannot POST/i.test(e.message)) {
      signalUnsupported = true;
      log('Backend chưa có tính năng "chờ tín hiệu" (bản cũ) -> tạm dùng liên lạc định kỳ. Deploy backend mới để dùng.');
      return (await beat('idle')).job;
    }
    // Bị cắt giữa chừng (Vercel giới hạn thời gian 1 lần gọi, proxy...) -> giảm thời gian chờ còn 1/2 (tối thiểu 5s).
    if (e instanceof ApiError && ([502, 504].includes(e.status) || /quá chậm|Timeout|ECONNRESET|UND_ERR/i.test(e.message))) {
      const next = Math.max(POLL_LIMITS.signalWaitSeconds[0], Math.floor(signalWait() / 2));
      if (next < signalWait()) {
        signalCap = next;
        log(`Kết nối chờ tín hiệu bị cắt sau ~${signalWait()}s -> giảm thời gian chờ còn ${next}s (xem SIGNAL_WAIT_SECONDS).`);
      }
    }
    lastHeartbeat = { at: new Date().toISOString(), ok: false, error: String(e.message) };
    throw e;
  } finally {
    waitAbort = null;
  }
}

async function checkUpdate({ manual = false } = {}) {
  if (update.checking) return update;
  update = { ...update, checking: true, error: '' };
  lastUpdateCheckMs = Date.now();
  try {
    const r = await checkForUpdate({ repo: config.updateRepo, current: VERSION, userAgent: `az-bot-kpi-fanpage/${VERSION}` });
    update = { ...update, checking: false, checkedAt: r.checkedAt, latest: r.latest, newer: r.newer, error: '' };
    if (r.newer && (manual || update.notified !== r.latest.version)) log(`Có bản bot mới v${r.latest.version} (đang chạy v${VERSION}).`);
    else if (manual) log(r.latest ? `Đang dùng bản mới nhất (v${VERSION}).` : `Repo ${config.updateRepo} chưa có release bot nào (tag bot-v...).`);
    if (r.newer) update.notified = r.latest.version;
  } catch (e) {
    update = { ...update, checking: false, checkedAt: new Date().toISOString(), error: e.message };
    if (manual) log(`Kiểm tra cập nhật lỗi: ${e.message}`);
  }
  return update;
}

/** Tải + cài đè bản mới. `auto` = tự động (chỉ bản VPS chạy nền). */
async function applyUpdate({ auto = false } = {}) {
  if (!IS_INSTALLED || process.platform !== 'win32')
    throw new UiError(400, 'Bản chạy tay (dev): cập nhật bằng git pull hoặc cài bộ cài mới, không tự cài đè được.');
  if (!update.newer || !update.latest) throw new UiError(400, 'Chưa có bản mới (bấm "Kiểm tra ngay" trước).');
  if (busy || pendingLocal) throw new UiError(409, 'Bot đang quét, cập nhật sau khi lượt này xong.');
  if (update.applying) throw new UiError(409, 'Đang cập nhật');
  const v = update.latest.version;
  update = { ...update, applying: true, error: '', message: `Đang tải bản v${v}...` };
  try {
    log(`${auto ? 'Tự cập nhật' : 'Cập nhật'} v${VERSION} -> v${v} (${update.latest.htmlUrl || config.updateRepo}).`);
    const file = await downloadUpdate(update.latest, path.join(DATA_DIR, 'updates'), {
      userAgent: `az-bot-kpi-fanpage/${VERSION}`,
      log,
    });
    writeState({ pendingUpdate: { from: VERSION, to: v, at: new Date().toISOString() } });
    const msg = await launchInstaller(file, { service: IS_SERVICE, logFile: path.join(DATA_DIR, 'logs', `update-${v}.log`) });
    log(msg);
    update = { ...update, applying: false, message: msg };
    return msg;
  } catch (e) {
    update = { ...update, applying: false, error: e.message, message: '' };
    log(`Cập nhật lỗi: ${e.message}`);
    throw e;
  }
}

/** Lúc khởi động: dọn tác vụ cập nhật cũ, ghi kết quả lần cập nhật trước. */
async function afterUpdateStartup() {
  await cleanupUpdateTask().catch(() => {});
  const pu = readState().pendingUpdate;
  if (!pu) return;
  if (compareVersions(VERSION, pu.to) >= 0) log(`Đã cập nhật thành công v${pu.from} -> v${VERSION}.`);
  else log(`Lần cập nhật lên v${pu.to} chưa thành công (đang chạy v${VERSION}). Xem ${path.join(DATA_DIR, 'logs', `update-${pu.to}.log`)}.`);
  writeState({ pendingUpdate: null });
}

async function loop() {
  log(`Agent bot KPI Fanpage v${VERSION} trên máy ${agentLabel()} -> ${api.base || '(chưa cấu hình)'}${IS_SERVICE ? ' (chạy nền bằng tác vụ Windows)' : ''}`);
  if (agentIdent.cloned)
    log(`Thư mục bot được chép từ máy ${agentIdent.previousHost ?? 'khác'} -> tạo mã máy mới cho máy này (web sẽ thấy là 1 máy riêng). Đặt "Tên máy (VPS)" ở giao diện bot.`);
  log(
    `${describeContact()} ` +
      `Quét: nghỉ ${config.pageDelaySeconds} giây giữa 2 Page, ${config.scanConcurrency} tab song song. Tự quét theo lịch: ${config.scheduleEnabled ? `BẬT (sáng ${config.scheduleMorning || 'tắt'}, tối ${config.scheduleEvening || 'tắt'}, tổng kết tuần ${config.scheduleWeekly ? `${WEEKDAY_LABEL[config.scheduleWeeklyDay]} ${config.scheduleWeekly}` : 'tắt'})` : 'TẮT (chỉ quét khi bấm Quét ngay)'}. ` +
      `Tự kiểm tra bản mới: ${config.autoUpdate ? `mỗi ${config.updateCheckHours} giờ (${config.updateRepo})` : 'TẮT'}.`,
  );
  pruneOldLogs();
  setInterval(pruneOldLogs, 6 * 3600_000).unref();
  // Kiểm tra bản mới lần đầu khoảng 2 phút sau khi khởi động.
  lastUpdateCheckMs = Date.now() - config.updateCheckHours * 3600_000 + 120_000;
  for (;;) {
    if (stopping) return;
    const missing = missingConfig();
    if (missing.length) {
      stickyError = `Chưa cấu hình ${missing.join(' + ')}. Mở giao diện bot để nhập.`;
      logErrorOnce(`${stickyError} (${uiPort ? `http://127.0.0.1:${uiPort}` : ENV_FILE})`);
      await sleep(60_000);
      continue;
    }
    // Chưa đăng nhập Facebook -> báo lên web, không tự quét theo lịch cho tới khi đăng nhập.
    const loggedIn = hasSession();
    if (!loggedIn) stickyError = `Chưa đăng nhập Facebook trên máy chạy bot. Mở Chromium (nút "Mở Chromium" / "Đăng nhập lại từ đầu" trong giao diện bot) để đăng nhập (hoặc ${HOW_TO_LOGIN}).`;
    else if (/^Chưa (đăng nhập Facebook|cấu hình)/.test(stickyError)) stickyError = '';

    if (pendingLocal) {
      const job = pendingLocal;
      pendingLocal = null;
      await execute({ ...job, source: 'manual' });
      continue;
    }

    lastContactError = false;
    const contactStarted = Date.now();
    if (config.pollMode !== 'off') {
      try {
        const job = await contactWeb();
        if (stopping) return;
        if (lastLoggedError) log('Đã kết nối lại được web.');
        lastLoggedError = '';
        if (job) {
          if (job.mode === 'newpages') await queueFromWeb(job.id);
          else if (job.mode === 'weekly') {
            // Web gửi sẵn các ngày T2-T7; backend cũ / thiếu -> tự tính theo ngày web chọn (hoặc tuần hiện tại).
            const cur = kpiDateOf(new Date(), config.startHour);
            const dates = job.dates?.length ? job.dates : weekDatesOf(job.date ?? cur).filter((d) => d < cur);
            await execute({ mode: 'weekly', dates, date: job.date, source: 'web', runId: job.id });
          } else if (job.mode === 'page') await execute({ mode: 'page', pageIds: [job.fanpageId], pageName: job.pageName, verify: job.verify === true, source: 'web', runId: job.id });
          else await execute({ mode: job.mode, date: job.date, ...(job.write ? { write: job.write } : {}), source: 'web', runId: job.id });
          continue;
        }
      } catch (e) {
        lastContactError = true;
        logErrorOnce(e instanceof ApiError ? e.message : `Lỗi liên lạc web: ${e.message}`);
      }
    }
    if (stopping) return;

    if (fbCheckDue()) {
      await periodicFbCheck();
      continue;
    }

    if (pageSyncDue()) await syncPagesFallback();

    // 2 LƯỢT CHÍNH theo lịch (sáng: chốt hôm qua, tối: tạm tính hôm nay). Đang mở trình duyệt xem -> chưa tự quét.
    const slot = loggedIn && !viewerOpen() && !manualOpen() && !autoPaused() ? dueSlot(new Date(), schedCfg(), readState().slotDone ?? {}, slotFailAt, RETRY_AFTER_FAIL_MS) : null;
    if (slot) {
      await runSlot(slot);
      continue;
    }

    // TỔNG KẾT TUẦN (v1.2.0): mặc định 23:59 Chủ nhật; lỡ giờ thì chạy bù trong 36 giờ.
    const wk = loggedIn && !viewerOpen() && !manualOpen() && !autoPaused() ? weeklyDue(new Date(), weeklyCfg(), readState().weeklyDone ?? null, weeklyFailAt, RETRY_AFTER_FAIL_MS) : null;
    if (wk) {
      await runWeekly(wk);
      continue;
    }

    // v1.2.3: QUÉT BÙ Page bị bỏ qua vì trình duyệt sập / treo - từng Page, 1 tab, đúng chế độ + ngày của lượt gốc.
    const retry = loggedIn && !viewerOpen() && !manualOpen() && !autoPaused() ? nextCrashRetry(crashRetry) : null;
    if (retry) {
      await runCrashRetry(retry);
      continue;
    }

    // POLL BỔ SUNG: Page mới thêm / còn thiếu ngày đã chốt -> bù LẦN LƯỢT TỪNG PAGE (mỗi vòng 1 Page).
    if (coverageDue()) await refreshCoverage();
    const item = loggedIn && !viewerOpen() && !manualOpen() && !autoPaused() ? nextItem(fillQueue, { autoEnabled: config.newPageBackfill, retryMs: RETRY_AFTER_FAIL_MS }) : null;
    if (item) {
      await runFillItem(item);
      continue;
    }

    if (loggedIn && !viewerOpen() && !manualOpen() && !autoPaused() && watchDue() && (await followerWatch())) continue;

    if (updateDue()) {
      await checkUpdate();
      // Chỉ bản VPS (chạy nền bằng SYSTEM) tự cài đè; bản local cần hỏi quyền Administrator -> chờ bấm "Cập nhật ngay".
      if (update.newer && IS_SERVICE && !busy && !pendingLocal) await applyUpdate({ auto: true }).catch(() => {});
      continue;
    }

    // Chờ tín hiệu: kết nối lại ngay (chính lần chờ ở web đã giãn nhịp). Lỗi -> nghỉ 30 giây.
    // (web trả về quá nhanh - < 3 giây - thì nghỉ 5 giây, tránh gọi dồn dập)
    if (useSignal() && !manualOpen() && !lastContactError && Date.now() - contactStarted >= 3000) continue;
    const base = config.pollMode === 'off' ? 15 * 60 : manualOpen() ? 30 : useSignal() ? (lastContactError ? 30 : 5) : pollSeconds();
    // Ngủ tới lần liên lạc kế tiếp, nhưng thức đúng lúc 9:00 / tới hạn kiểm tra bản mới nếu sớm hơn.
    await sleep(Math.min(base * 1000, msUntilNextSlot() + 5_000, msUntilUpdateCheck() + 1000));
  }
}

/** NÚT NGUỒN: tắt hẳn bot, ghi cờ để không tự chạy lại (run-agent.cmd / khởi động máy) cho tới khi bật lại. */
async function powerOff(by) {
  if (stopping) return;
  stopping = true;
  log(`== TẮT BOT bằng nút nguồn (${by}). Bot sẽ KHÔNG tự chạy lại cho tới khi bật bằng Start Menu > AZ Bot KPI Fanpage > Bat bot. ==`);
  try {
    fs.mkdirSync(path.dirname(STOP_FLAG_FILE), { recursive: true });
    fs.writeFileSync(STOP_FLAG_FILE, JSON.stringify({ at: new Date().toISOString(), by, host: HOST, version: VERSION }));
  } catch (e) {
    log(`  ! Không ghi được cờ tắt ${STOP_FLAG_FILE}: ${e.message}`);
  }
  waitAbort?.abort();
  if (!missingConfig().length) {
    if (currentRunId) await api.finishRun(currentRunId, { status: 'failed', message: 'Bot bị tắt bằng nút nguồn giữa lượt quét.' }).catch(() => {});
    await api
      .reportStopped({ host: HOST, version: VERSION, pollSeconds: reportedPoll(), message: 'Bot đã TẮT bằng nút nguồn trên máy bot (không tự chạy lại).', claim: false, ...agentFields(agentIdent) })
      .catch(() => {});
  }
  try {
    fs.rmSync(UI_PORT_FILE, { force: true });
  } catch {}
  if (holdingLock) releaseLock();
  // Đợi giao diện nhận phản hồi rồi mới thoát (mã 0 = tác vụ Windows không coi là lỗi để bật lại).
  setTimeout(() => process.exit(0), 500);
}

// ===================== Giao diện cục bộ =====================

const secretHint = (s) => (s ? `••••${s.slice(-4)}` : '');
const fileTime = (f) => {
  try {
    return fs.statSync(f).mtime.toISOString();
  } catch {
    return null;
  }
};

/** Thử kết nối với cấu hình đưa vào (chưa lưu) hoặc cấu hình hiện tại. */
async function testConnection({ apiUrl, secret } = {}) {
  const url = String(apiUrl ?? config.apiUrl).trim();
  const sec = String(secret || config.secret).trim();
  const steps = [];
  if (!url) return { ok: false, steps: [{ name: 'Địa chỉ API', ok: false, detail: 'Chưa nhập' }] };
  if (!sec) return { ok: false, steps: [{ name: 'Mã bí mật', ok: false, detail: 'Chưa nhập' }] };
  const { base, warning } = normalizeApiUrl(url);
  if (warning) steps.push({ name: 'Địa chỉ API', ok: true, detail: warning });
  const t = createApi(url, sec);
  try {
    await t.ping();
    steps.push({ name: 'Kết nối backend + mã bí mật', ok: true, detail: base });
  } catch (e) {
    if (e.status !== 404) {
      steps.push({ name: 'Kết nối backend + mã bí mật', ok: false, detail: e.message });
      return { ok: false, steps };
    }
    steps.push({ name: 'Kết nối backend', ok: true, detail: 'Backend bản cũ (chưa có /ping), thử tiếp...' });
  }
  try {
    const pages = await t.listPages();
    steps.push({
      name: 'Danh sách Page',
      ok: true,
      detail: pages.length
        ? `${pages.length} Page: ${pages.slice(0, 4).map((p) => p.name).join(', ')}${pages.length > 4 ? '...' : ''}`
        : 'Chưa có Page Facebook nào trong module Fanpage',
    });
  } catch (e) {
    steps.push({ name: 'Danh sách Page', ok: false, detail: e.message });
  }
  return { ok: steps.every((s) => s.ok), steps };
}

/** v1.1.3: xoá nhật ký cũ hơn config.logKeepDays ngày - chạy lúc khởi động rồi mỗi 6 giờ. */
function pruneOldLogs() {
  const r = pruneLogs(LOG_DIR, config.logKeepDays);
  if (r.removed) log(`Đã dọn ${r.removed} file nhật ký cũ hơn ${config.logKeepDays} ngày.`);
}

function tailLog(lines = 250) {
  const out = [];
  for (const back of [1, 0]) {
    const d = new Date(Date.now() - back * 86400000).toISOString().slice(0, 10);
    try {
      out.push(...fs.readFileSync(path.join(path.dirname(todayLogFile()), `${d}.log`), 'utf8').split('\n'));
    } catch {}
  }
  return out.filter(Boolean).slice(-lines).join('\n');
}

function runCheck(fb) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(ROOT, 'src', 'check.mjs'), ...(fb ? ['--fb'] : [])], { env: process.env, windowsHide: true });
    let out = '';
    child.stdout.on('data', (d) => (out += d));
    child.stderr.on('data', (d) => (out += d));
    const t = setTimeout(() => child.kill(), 120000);
    child.on('close', (code) => {
      clearTimeout(t);
      resolve({ ok: code === 0, output: out.replace(/\x1b\[[0-9;]*m/g, '') });
    });
  });
}

const routes = {
  'GET /api/status': async () => ({
    version: VERSION,
    host: HOST,
    // v1.1.9 nhiều máy: mã + tên máy, phần Page web chia cho máy này (null = quét tất cả).
    agent: { id: agentIdent.id, name: agentIdent.name ?? null },
    // v1.2.0: cửa sổ Chromium dùng tay đang mở (null = không).
    manualWindow: manualWindowInfo(),
    fleet,
    mode: MODE,
    service: IS_SERVICE,
    legacyWindows: IS_LEGACY_WINDOWS,
    envFile: ENV_FILE,
    uiPort,
    scan: busy ? scanState : null,
    config: {
      apiUrl: config.apiUrl,
      secretSet: !!config.secret,
      secretHint: secretHint(config.secret),
      scheduleEnabled: config.scheduleEnabled,
      sendProvisional: config.sendProvisional,
      scanMode: config.scanMode,
      scanOpenForEngagement: config.scanOpenForEngagement,
      headless: config.headless,
      startHour: config.startHour,
      pollMode: config.pollMode,
      pollSeconds: config.pollSeconds,
      pollSecondsOffHours: config.pollSecondsOffHours,
      runningPollSeconds: config.runningPollSeconds,
      signalWaitSeconds: config.signalWaitSeconds,
      signalAllDay: config.signalAllDay,
      autoUpdate: config.autoUpdate,
      updateCheckHours: config.updateCheckHours,
      updateRepo: config.updateRepo,
      pageDelaySeconds: config.pageDelaySeconds,
      scanConcurrency: config.scanConcurrency,
      tabCap: tabCapForRam(),
      ramGb: ramGb(),
      scanIgnoreRam: config.scanIgnoreRam,
      agentName: agentIdent.name ?? '',
      tabRecyclePages: config.tabRecyclePages,
      engagementOpen: config.engagementOpen,
      fbBackupMax: config.fbBackupMax,
      autoSwitchSession: config.autoSwitchSession,
      fbCheckHours: config.fbCheckHours,
      newPageBackfill: config.newPageBackfill,
      backfillMaxDays: config.backfillMaxDays,
      scheduleMorning: config.scheduleMorning,
      scheduleEvening: config.scheduleEvening,
      scheduleWeekly: config.scheduleWeekly,
      scheduleWeeklyDay: config.scheduleWeeklyDay,
    },
    limits: POLL_LIMITS,
    contact: {
      mode: config.pollMode,
      label: POLL_MODE_LABEL[config.pollMode],
      activeSignal: useSignal(),
      signalUnsupported,
      signalCap,
      workingHours: isVnWorkingHours(),
      description: describeContact(),
    },
    update: {
      ...update,
      current: VERSION,
      canAutoApply: IS_SERVICE,
      canApply: IS_INSTALLED && process.platform === 'win32',
      nextCheckAt: config.autoUpdate ? new Date(lastUpdateCheckMs + config.updateCheckHours * 3600_000).toISOString() : null,
    },
    canPowerOff: true,
    missing: missingConfig(),
    heartbeat: lastHeartbeat,
    busy,
    stopRequested,
    autoPausedUntil: autoPaused() ? new Date(autoPausedUntil).toISOString() : null,
    progress,
    stickyError,
    pendingLocal: !!pendingLocal,
    lastResult,
    lastSentFinal: readState().lastSentFinal ?? null,
    nextScheduledAt: nextScheduledAt() ?? null,
    facebook: {
      loggedIn: hasSession(),
      savedAt: fileTime(SESSION_FILE),
      loginRunning: !!loginProc,
      canLoginHere: !IS_SERVICE,
      // Bản Production: mở được Chromium (cửa sổ) trên màn hình RDP qua Task Scheduler.
      canOpenWindow: !IS_SERVICE || process.platform === 'win32',
      howTo: HOW_TO_LOGIN,
      check: fbCheck,
      checking: fbChecking,
      report: facebookReport(),
      sessions: listSessions(),
      viewer: viewerInfo(),
    },
    pages: {
      count: pageSync?.count ?? null,
      syncedAt: pageSync?.at ?? null,
      source: pageSync?.source ?? null,
      queue: fillQueue.map((q) => ({ id: q.id, name: q.name, days: q.dates.length, dates: describeDates(q.dates), source: q.source, failAt: q.failAt || null })),
      crashRetry: crashRetry.map((q) => ({ id: q.id, name: q.name, mode: q.mode, dates: describeDates(q.dates), attempts: q.attempts, notBefore: new Date(q.notBefore).toISOString(), reason: q.reason })),
      coverageAt: coverageAt ? new Date(coverageAt).toISOString() : null,
    },
    schedule: {
      ...schedCfg(),
      done: readState().slotDone ?? {},
      weekly: config.scheduleWeekly,
      weeklyDay: config.scheduleWeeklyDay,
      weeklyDayLabel: WEEKDAY_LABEL[config.scheduleWeeklyDay],
      weeklyDone: readState().weeklyDone ?? null,
      lastWeekly: readState().lastWeekly ?? null,
      nextWeeklyAt: nextWeeklyAt(new Date(), weeklyCfg(), readState().weeklyDone ?? null)?.toISOString() ?? null,
    },
    currentKpiDate: kpiDateOf(new Date(), config.startHour),
    autostart: { supported: autostartSupported() },
  }),

  // Đọc trạng thái tác vụ Windows chậm (~1 giây) nên tách riêng, giao diện chỉ gọi khi mở trang / sau khi đổi.
  'GET /api/autostart': async () => ({ supported: autostartSupported(), state: autostartSupported() ? await getAutostart() : 'unknown' }),

  'GET /api/logs': async (_b, q) => ({ text: tailLog(Math.min(1000, Number(q.lines) || 250)) }),

  // v1.1.3: xoá toàn bộ nhật ký (file hôm nay được làm trống, các file khác bị xoá).
  'POST /api/logs/clear': async () => {
    const r = clearAllLogs(LOG_DIR, todayLogFile());
    log(`Đã xoá nhật ký (${r.removed} file, ${Math.round(r.bytes / 1024)} KB) từ giao diện.`);
    return r;
  },

  'POST /api/test': async (b) => testConnection({ apiUrl: b.apiUrl, secret: b.secret }),

  'POST /api/config': async (b) => {
    const patch = {};
    if (b.apiUrl !== undefined) {
      const u = String(b.apiUrl).trim();
      if (u && !/^https?:\/\//i.test(u)) throw new UiError(400, 'Địa chỉ API phải bắt đầu bằng https:// (hoặc http:// khi thử local)');
      patch.AZ_API_URL = u;
    }
    if (b.secret) {
      const s = String(b.secret).trim();
      if (s.length < 8) throw new UiError(400, 'Mã bí mật quá ngắn');
      patch.FANPAGE_KPI_BOT_SECRET = s;
    }
    if (typeof b.scheduleEnabled === 'boolean') patch.SCHEDULE_ENABLED = String(b.scheduleEnabled);
    if (typeof b.sendProvisional === 'boolean') patch.SEND_PROVISIONAL = String(b.sendProvisional);
    if (b.scanMode === 'fast' || b.scanMode === 'full') patch.SCAN_MODE = b.scanMode;
    if (typeof b.scanOpenForEngagement === 'boolean') patch.SCAN_OPEN_FOR_ENGAGEMENT = String(b.scanOpenForEngagement);
    if (['', 'true', 'false'].includes(b.headless)) patch.HEADLESS = b.headless;
    if (typeof b.autoSwitchSession === 'boolean') patch.FB_AUTO_SWITCH = String(b.autoSwitchSession);
    if (typeof b.newPageBackfill === 'boolean') patch.NEW_PAGE_BACKFILL = String(b.newPageBackfill);
    // v1.1.9: bỏ giới hạn số tab theo RAM (chạy tối đa 3 tab kể cả VPS 2 GB).
    if (typeof b.scanIgnoreRam === 'boolean') patch.SCAN_IGNORE_RAM = b.scanIgnoreRam ? '1' : '0';
    // v1.1.9: tên máy (VPS) - lưu ở máy này (data/state.json), đồng bộ lên web ở lần liên lạc kế tiếp.
    let renamed = false;
    if (b.agentName !== undefined && b.agentName !== null && cleanName(b.agentName) !== (agentIdent.name ?? null)) {
      agentIdent = setAgentName(agentIdent, b.agentName);
      renamed = true;
      log(`Đã đặt tên máy: ${agentIdent.name ?? '(bỏ tên)'}.`);
    }
    for (const [key, envKey, label] of [
      ['scheduleMorning', 'SCHEDULE_MORNING', 'Giờ quét sáng'],
      ['scheduleEvening', 'SCHEDULE_EVENING', 'Giờ quét tối'],
      ['scheduleWeekly', 'SCHEDULE_WEEKLY', 'Giờ tổng kết tuần'],
    ]) {
      if (b[key] === undefined || b[key] === null) continue;
      const v = String(b[key]).trim();
      if (v && parseHHMM(v) === null) throw new UiError(400, `${label} phải dạng HH:MM (vd 09:00), bỏ trống = tắt lượt này`);
      // v1.1.6: giờ quét sáng TỰ DO. Trước giờ bắt đầu ngày KPI -> bot gửi tạm tính, lượt tối tự chốt lại (xem planDates).
      patch[envKey] = v ? fmtHHMM(parseHHMM(v)) : 'off';
    }
    if (b.scheduleWeeklyDay !== undefined && b.scheduleWeeklyDay !== null && b.scheduleWeeklyDay !== '') {
      const d = Number(b.scheduleWeeklyDay);
      if (!Number.isInteger(d) || d < 0 || d > 6) throw new UiError(400, 'Thứ tổng kết tuần phải từ 0 (Chủ nhật) đến 6 (Thứ 7)');
      patch.SCHEDULE_WEEKLY_DAY = d;
    }
    for (const [key, envKey, label] of [
      ['pageDelaySeconds', 'PAGE_DELAY_SECONDS', 'Nghỉ giữa 2 Page (giây)'],
      ['scanConcurrency', 'SCAN_CONCURRENCY', 'Số tab quét song song'],
      ['tabRecyclePages', 'TAB_RECYCLE_PAGES', 'Mở tab mới sau mỗi (Page)'],
      ['fbBackupMax', 'FB_BACKUP_MAX', 'Số phiên dự phòng tối đa'],
      ['fbCheckHours', 'FB_CHECK_HOURS', 'Tự kiểm tra phiên mỗi (giờ)'],
      ['backfillMaxDays', 'BACKFILL_MAX_DAYS', 'Số ngày bù tối đa'],
    ]) {
      if (b[key] === undefined || b[key] === null || b[key] === '') continue;
      const v = Number(b[key]);
      const [min, max] = POLL_LIMITS[key];
      if (!Number.isInteger(v) || v < min || v > max) throw new UiError(400, `${label} phải là số nguyên từ ${min} đến ${max}`);
      patch[envKey] = v;
    }
    updateEnvFile(patch);
    api = makeApi();
    lastLoggedError = '';
    log(`Đã lưu cấu hình từ giao diện (${[...Object.keys(patch), ...(renamed ? ['tên máy'] : [])].join(', ') || 'không đổi gì'}).`);
    const test = missingConfig().length ? null : await testConnection();
    wake();
    return { ok: true, test };
  },

  // Danh sách Page đồng bộ từ web + quét riêng 1 Page (v1.0.9).
  'GET /api/pages': async () => {
    if (missingConfig().length) return pageList;
    return pageList.at ? pageList : loadPageList();
  },
  'POST /api/pages/sync': async () => {
    if (missingConfig().length) throw new UiError(400, 'Chưa cấu hình địa chỉ API + mã bí mật');
    return loadPageList();
  },
  'POST /api/pages/scan': async (b) => {
    if (manualOpen()) throw new UiError(409, MANUAL_BUSY_MSG);
    if (missingConfig().length) throw new UiError(400, 'Chưa cấu hình địa chỉ API + mã bí mật');
    if (!hasSession()) throw new UiError(400, `Chưa đăng nhập Facebook. ${HOW_TO_LOGIN}`);
    if (busy || pendingLocal) throw new UiError(409, 'Bot đang quét, chờ lượt này xong');
    const id = Number(b.id);
    const find = () => pageList.pages.find((p) => Number(p.id) === id);
    const target = find() ?? (await loadPageList(), find());
    if (!target) throw new UiError(404, 'Page này không còn trong danh sách trên web. Bấm "Đồng bộ ngay".');
    let dates;
    if (b.from || b.to) {
      const from = b.from || b.to;
      const to = b.to || b.from;
      if (![from, to].every((d) => /^\d{4}-\d{2}-\d{2}$/.test(d))) throw new UiError(400, 'Ngày không hợp lệ');
      if (from > to) throw new UiError(400, 'Ngày bắt đầu phải trước ngày kết thúc');
      const current = kpiDateOf(new Date(), config.startHour);
      if (to > current) throw new UiError(400, `Ngày KPI ${to} chưa bắt đầu (ngày KPI hiện tại là ${current})`);
      dates = dateRange(from, to, 31);
      if (dates[0] !== from) throw new UiError(400, 'Tối đa 31 ngày mỗi lượt');
    }
    if (busy || pendingLocal) throw new UiError(409, 'Bot đang quét, chờ lượt này xong');
    pendingLocal = { mode: 'page', pageIds: [id], pageName: target.name, ...(b.verify === true ? { verify: true } : {}), ...(dates ? { dates } : {}) };
    wake();
    return { queued: true, name: target.name, verify: b.verify === true };
  },

  'POST /api/scan': async (b) => {
    if (manualOpen()) throw new UiError(409, MANUAL_BUSY_MSG);
    const mode = ['catchup', 'today', 'date', 'backfill', 'range', 'newpages', 'fill', 'weekly'].includes(b.mode) ? b.mode : 'catchup';
    const needsDate = mode === 'date' || mode === 'backfill';
    if (needsDate && !/^\d{4}-\d{2}-\d{2}$/.test(b.date || '')) throw new UiError(400, 'Chọn ngày KPI');
    if (mode === 'newpages' || mode === 'fill') {
      // newpages: Page còn thiếu ngày từ mốc cũ nhất trong Workbase; fill: Page chưa chốt trong khoảng ngày đã chọn.
      // Xếp hàng đợi (mỗi Page 1 lượt, quét lần lượt), không đợi lượt đang chạy.
      if (missingConfig().length) throw new UiError(400, 'Chưa cấu hình địa chỉ API + mã bí mật');
      const ok = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
      if (mode === 'fill') {
        if (!ok(b.from) || !ok(b.to || b.from)) throw new UiError(400, 'Chọn khoảng ngày');
        const current = kpiDateOf(new Date(), config.startHour);
        if ((b.to || b.from) >= current) throw new UiError(400, `Chỉ bù được ngày ĐÃ CHỐT (trước ngày KPI hiện tại ${current}). Ngày đang diễn ra dùng "Quét ngày đã chọn".`);
      }
      const items = await refreshCoverage({ force: true, source: 'manual', ...(mode === 'fill' ? { from: b.from, to: b.to || b.from } : {}) });
      wake();
      return { queued: items.length, pages: items.map((q) => ({ name: q.name, dates: describeDates(q.dates) })) };
    }
    let dates;
    if (mode === 'range') {
      // Khoảng ngày chọn ở giao diện bot: quét 1 lượt cho mọi Page (cuộn tab Reels 1 lần cho cả khoảng).
      const ok = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
      if (!ok(b.from) || !ok(b.to)) throw new UiError(400, 'Chọn ngày bắt đầu và ngày kết thúc');
      if (b.from > b.to) throw new UiError(400, 'Ngày bắt đầu phải trước ngày kết thúc');
      const current = kpiDateOf(new Date(), config.startHour);
      if (b.to > current) throw new UiError(400, `Ngày KPI ${b.to} chưa bắt đầu (ngày KPI hiện tại là ${current})`);
      dates = dateRange(b.from, b.to, 31);
      if (dates[0] !== b.from) throw new UiError(400, 'Tối đa 31 ngày mỗi lượt');
    }
    if (mode === 'date') {
      const current = kpiDateOf(new Date(), config.startHour);
      if (b.date > current) throw new UiError(400, `Ngày KPI ${b.date} chưa bắt đầu (ngày KPI hiện tại là ${current})`);
    }
    if (mode === 'weekly') {
      // Tổng kết tuần chứa ngày chọn (bỏ trống = tuần hiện tại): T2 -> T7, chỉ ngày đã chốt.
      const current = kpiDateOf(new Date(), config.startHour);
      const anchor = /^\d{4}-\d{2}-\d{2}$/.test(b.date || '') ? b.date : current;
      dates = weekDatesOf(anchor).filter((d) => d < current);
      if (!dates.length) throw new UiError(400, 'Tuần này chưa có ngày KPI nào đã chốt để tổng kết');
    }
    if (missingConfig().length) throw new UiError(400, 'Chưa cấu hình địa chỉ API + mã bí mật');
    if (!hasSession()) throw new UiError(400, `Chưa đăng nhập Facebook. ${HOW_TO_LOGIN}`);
    if (busy || pendingLocal) throw new UiError(409, 'Bot đang quét, chờ lượt này xong');
    // v1.2.1: quét lại ngày / khoảng ngày đã có số liệu -> người dùng chọn Ghi đè / Bổ sung / Chỉ Page còn thiếu.
    const write = (mode === 'date' || mode === 'range') && ['merge', 'missing'].includes(b.write) ? b.write : undefined;
    pendingLocal = { mode, ...(needsDate ? { date: b.date } : {}), ...(dates ? { dates } : {}), ...(write ? { write } : {}) };
    wake();
    return { queued: true, ...(write ? { write } : {}) };
  },

  /**
   * v1.2.1: XEM TRƯỚC khi "Quét ngày đã chọn": mỗi ngày đã có số liệu chốt / tạm tính của bao nhiêu Page (trong phần Page của
   * máy này) -> giao diện hỏi Ghi đè / Bổ sung / Chỉ Page còn thiếu. Backend cũ (chưa có API) -> { supported: false }.
   */
  'POST /api/scan/preview': async (b) => {
    if (missingConfig().length) throw new UiError(400, 'Chưa cấu hình địa chỉ API + mã bí mật');
    const ok = (d) => /^\d{4}-\d{2}-\d{2}$/.test(d || '');
    const from = b.from, to = b.to || b.from;
    if (!ok(from) || !ok(to) || from > to) throw new UiError(400, 'Chọn khoảng ngày hợp lệ');
    const current = kpiDateOf(new Date(), config.startHour);
    const dates = dateRange(from, to, 31).filter((d) => d <= current);
    const [pages, st] = await Promise.all([api.listPages(), api.finalStatus(dates)]);
    if (!st) return { supported: false, dates, total: pages.length };
    const ids = new Set(pages.map((p) => Number(p.id)));
    const perDate = dates.map((d) => ({
      date: d,
      current: d === current,
      final: (st[d]?.final ?? []).filter((id) => ids.has(Number(id))).length,
      provisional: (st[d]?.provisional ?? []).filter((id) => ids.has(Number(id))).length,
    }));
    const finals = dates.filter((d) => d < current);
    const notFinal = pages.filter((p) => finals.some((d) => !(st[d]?.final ?? []).map(Number).includes(Number(p.id)))).length;
    return { supported: true, dates, total: pages.length, perDate, hasData: perDate.some((x) => x.final || x.provisional), notFinal, finalsCount: finals.length };
  },

  'POST /api/autostart': async (b) => ({ state: await setAutostart(!!b.enabled) }),

  // v1.0.8: DỪNG lượt quét đang chạy (vd để cập nhật bản mới). Dừng trước Page kế tiếp; Page đã gửi số liệu thì giữ.
  // Sau đó tạm không tự quét theo lịch / kéo bù 15 phút (bấm "Cho tự quét lại" để bỏ tạm dừng).
  'POST /api/stop': async () => {
    if (!busy && !pendingLocal) throw new UiError(409, 'Bot đang không quét.');
    pendingLocal = null;
    stopRequested = true;
    autoPausedUntil = Date.now() + AUTO_PAUSE_MS;
    progress = 'Đang dừng (chờ xong Page đang quét dở)…';
    log('Đã bấm "Dừng quét": dừng trước Page kế tiếp, tạm không tự quét 15 phút.');
    wake();
    return { stopping: true, autoPausedUntil: new Date(autoPausedUntil).toISOString() };
  },
  'POST /api/resume-auto': async () => {
    autoPausedUntil = 0;
    log('Đã cho tự quét lại (bỏ tạm dừng).');
    wake();
    return { ok: true };
  },

  // Chế độ liên lạc với web + các chu kỳ (giây).
  'POST /api/poll': async (b) => {
    const patch = {};
    if (b.pollMode !== undefined) {
      if (!['interval', 'signal', 'off'].includes(b.pollMode)) throw new UiError(400, 'Chế độ liên lạc không hợp lệ');
      patch.POLL_MODE = b.pollMode;
    }
    const intField = (key, envKey, label) => {
      if (b[key] === undefined || b[key] === null || b[key] === '') return;
      const v = Number(b[key]);
      const [min, max] = POLL_LIMITS[key];
      if (!Number.isInteger(v) || v < min || v > max) throw new UiError(400, `${label} phải là số nguyên từ ${min} đến ${max}`);
      patch[envKey] = v;
    };
    intField('pollSeconds', 'POLL_SECONDS', 'Chu kỳ giờ làm việc (giây)');
    intField('pollSecondsOffHours', 'POLL_SECONDS_OFFHOURS', 'Chu kỳ ngoài giờ (giây)');
    intField('signalWaitSeconds', 'SIGNAL_WAIT_SECONDS', 'Thời gian chờ tín hiệu (giây)');
    intField('runningPollSeconds', 'RUNNING_POLL_SECONDS', 'Chu kỳ khi đang quét (giây)');
    if (typeof b.signalAllDay === 'boolean') patch.SIGNAL_ALL_DAY = String(b.signalAllDay);
    updateEnvFile(patch);
    signalCap = null;
    signalUnsupported = false;
    log(`Đã lưu cài đặt liên lạc web. ${describeContact()}`);
    wake();
    return { ok: true, description: describeContact() };
  },

  // Cài đặt tự cập nhật.
  'POST /api/update/config': async (b) => {
    const patch = {};
    if (typeof b.autoUpdate === 'boolean') patch.AUTO_UPDATE = String(b.autoUpdate);
    if (b.updateCheckHours !== undefined && b.updateCheckHours !== '') {
      const v = Number(b.updateCheckHours);
      const [min, max] = POLL_LIMITS.updateCheckHours;
      if (!Number.isInteger(v) || v < min || v > max) throw new UiError(400, `Chu kỳ kiểm tra phải từ ${min} đến ${max} giờ`);
      patch.UPDATE_CHECK_HOURS = v;
    }
    if (b.updateRepo !== undefined) {
      const r = String(b.updateRepo).trim() || DEFAULT_UPDATE_REPO;
      if (!/^[\w.-]+\/[\w.-]+$/.test(r)) throw new UiError(400, 'Repo phải dạng chủ/tên-repo, ví dụ tuannho0802/AZ_Workbase');
      patch.UPDATE_REPO = r;
    }
    updateEnvFile(patch);
    log(`Đã lưu cài đặt cập nhật: tự kiểm tra ${config.autoUpdate ? `mỗi ${config.updateCheckHours} giờ` : 'TẮT'}, repo ${config.updateRepo}.`);
    wake();
    return { ok: true };
  },
  'POST /api/update/check': async () => checkUpdate({ manual: true }),
  'POST /api/update/apply': async () => ({ message: await applyUpdate() }),

  // NÚT NGUỒN: tắt hẳn bot. Đang quét thì phải xác nhận (force) vì lượt quét sẽ bị huỷ.
  'POST /api/power-off': async (b) => {
    if ((busy || pendingLocal) && !b.force) throw new UiError(409, 'Bot đang quét. Xác nhận lại để tắt luôn (lượt quét này sẽ bị huỷ).');
    if (update.applying) throw new UiError(409, 'Bot đang tải bản cập nhật, chờ xong rồi tắt.');
    void powerOff('giao diện quản lý');
    return { ok: true, message: 'Bot đang tắt. Bật lại: Start Menu > AZ Bot KPI Fanpage > Bat bot.' };
  },

  /**
   * Mở CHROMIUM THẬT (cửa sổ) để đăng nhập / xác minh Facebook. body.mode: 'active' (phiên đang dùng) | 'fresh' (trình duyệt
   * trống, đăng nhập lại từ đầu -> phiên đang dùng) | 'backup' (trống -> lưu phiên dự phòng) | 'session' (+ sessionId).
   * Bản Production: mở trong phiên Windows của người đang đăng nhập (RDP) qua Task Scheduler.
   */
  'POST /api/login': async (b = {}) => {
    if (busy || pendingLocal) throw new UiError(409, 'Bot đang quét. Chờ lượt này xong rồi mở Chromium.');
    if (manualOpen()) throw new UiError(409, 'Cửa sổ Chromium dùng tay đang mở trên máy bot (xem màn hình RDP). Đóng cửa sổ đó trước khi mở cửa sổ mới.');
    if (viewerOpen()) await stopViewer({ reason: 'mở Chromium (cửa sổ)', log });
    // v1.2.0: 'browse' = phiên đang dùng, để lướt Facebook bằng tay (giữ tối đa 3 giờ).
    const opts = { mode: ['fresh', 'backup', 'session', 'browse'].includes(b.mode) ? b.mode : 'active', sessionId: b.sessionId, label: b.label };
    if (IS_SERVICE) {
      if (process.platform !== 'win32') throw new UiError(400, `Chỉ hỗ trợ trên Windows. Làm: ${HOW_TO_LOGIN}.`);
      try {
        const r = await launchLoginInUserSession(opts);
        log(`Mở Chromium (cửa sổ) đăng nhập Facebook trên màn hình của ${r.user} (${opts.mode}).`);
        fbCheck = fbCheck ? { ...fbCheck, at: new Date(0).toISOString() } : fbCheck; // lưu xong bot tự kiểm tra lại
        return { started: true, user: r.user };
      } catch (e) {
        throw new UiError(400, e.message);
      }
    }
    if (loginProc) throw new UiError(409, 'Cửa sổ đăng nhập đang mở');
    loginProc = spawn(process.execPath, [path.join(ROOT, 'src', 'login.mjs'), ...loginArgs(opts).map((a) => a.replace(/^"|"$/g, ''))], { env: process.env, windowsHide: false });
    // v1.2.0: login.mjs tự ghi vào nhật ký bot -> chỉ đọc bỏ (tránh ghi 2 lần, tránh nghẽn ống).
    loginProc.stdout.on('data', () => {});
    loginProc.stderr?.on('data', (d) => log(`[Chromium] ${String(d).trim().slice(0, 300)}`));
    loginProc.on('close', () => {
      loginProc = null;
      wake();
    });
    return { started: true };
  },

  'POST /api/check': async (b) => runCheck(!!b.facebook),

  // ---- Phiên đăng nhập Facebook (đang dùng + dự phòng) ----
  'GET /api/sessions': async () => ({ sessions: listSessions(), check: fbCheck, max: config.fbBackupMax, autoSwitch: config.autoSwitchSession }),
  /** Kiểm tra thật 1 phiên (id) hoặc tất cả (all=true). */
  'POST /api/sessions/check': async (b) => {
    if (busy || pendingLocal) throw new UiError(409, 'Bot đang quét, kiểm tra sau khi lượt này xong.');
    if (viewerOpen()) throw new UiError(409, 'Đang mở Trình duyệt Facebook của bot - đóng lại rồi kiểm tra.');
    if (fbChecking) throw new UiError(409, 'Đang kiểm tra');
    if (!(holdingLock = acquireLock())) throw new UiError(409, 'Bot đang bận (có lượt quét khác trên máy này).');
    fbChecking = true;
    try {
      const ids = b.all ? listSessions().filter((x) => x.exists).map((x) => x.id) : [b.id || ACTIVE_ID];
      const results = [];
      for (const id of ids) {
        const chk = await checkSessionNow(id);
        results.push({ id, ...chk });
        log(`Kiểm tra phiên ${id === ACTIVE_ID ? 'đang dùng' : `dự phòng ${id}`}: ${sessionStatusText(chk.status)}${chk.detail ? ` - ${chk.detail}` : ''}.`);
      }
      return { results, sessions: listSessions() };
    } finally {
      fbChecking = false;
      releaseLock();
      holdingLock = false;
    }
  },
  /** Dùng 1 phiên dự phòng làm phiên chính (phiên cũ chuyển xuống dự phòng). */
  'POST /api/sessions/use': async (b) => {
    if (busy || pendingLocal) throw new UiError(409, 'Bot đang quét, đổi phiên sau khi lượt này xong.');
    if (viewerOpen()) await stopViewer({ reason: 'đổi phiên', log });
    try {
      promoteBackup(String(b.id));
    } catch (e) {
      throw new UiError(400, e.message);
    }
    log(`Đổi phiên Facebook đang dùng sang phiên dự phòng ${b.id} (bấm ở giao diện).`);
    const prev = listSessions()[0];
    setFbCheck(prev.lastCheck ?? { status: 'unknown', detail: 'Chưa kiểm tra', at: new Date(0).toISOString() });
    wake();
    return { sessions: listSessions() };
  },
  'POST /api/sessions/remove': async (b) => {
    try {
      removeBackup(String(b.id));
    } catch (e) {
      throw new UiError(400, e.message);
    }
    log(`Đã xoá phiên dự phòng ${b.id}.`);
    return { sessions: listSessions() };
  },
  'POST /api/sessions/label': async (b) => {
    try {
      setLabel(String(b.id), b.label);
    } catch (e) {
      throw new UiError(400, e.message);
    }
    return { sessions: listSessions() };
  },

  // ---- "Trình duyệt Facebook của bot" (xem + thao tác Facebook trong giao diện, chạy được cả bản Production) ----
  'POST /api/viewer/start': async (b) => {
    if (busy || pendingLocal) throw new UiError(409, 'Bot đang quét. Chờ lượt này xong rồi mở trình duyệt.');
    const sessionId = b.session === 'new' ? null : b.session && b.session !== ACTIVE_ID ? String(b.session) : ACTIVE_ID;
    if (sessionId && !readSessionState(sessionId) && sessionId !== ACTIVE_ID) throw new UiError(400, 'Không tìm thấy phiên dự phòng');
    try {
      return await startViewer({ sessionId, url: b.url, log });
    } catch (e) {
      throw new UiError(400, String(e.message).split('\n')[0]);
    }
  },
  'GET /api/viewer/frame': async () => {
    if (!viewerOpen()) return { open: false };
    return { open: true, ...(await viewerFrame()) };
  },
  'POST /api/viewer/input': async (b) => {
    try {
      return await viewerInput(b);
    } catch (e) {
      throw new UiError(400, String(e.message).split('\n')[0]);
    }
  },
  'POST /api/viewer/save': async (b) => {
    try {
      const r = await viewerSave({ as: b.as === 'backup' ? 'backup' : 'active', label: String(b.label ?? '').slice(0, 60), max: config.fbBackupMax });
      log(r.saved === 'backup' ? `Đã lưu phiên dự phòng (tài khoản …${String(r.accountId).slice(-4)}).` : `Đã lưu phiên đang dùng (tài khoản …${String(r.accountId).slice(-4)}) từ Trình duyệt Facebook của bot.`);
      if (r.saved === 'active') setFbCheck({ status: 'ok', detail: '', at: new Date().toISOString(), accountId: r.accountId });
      wake();
      return { ...r, sessions: listSessions() };
    } catch (e) {
      throw new UiError(400, e.message);
    }
  },
  'POST /api/viewer/stop': async () => stopViewer({ reason: 'bấm Đóng', log }),
};

const stop = () => {
  log('Dừng agent.');
  if (holdingLock) releaseLock();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

// Agent được chạy = người dùng muốn bot chạy -> bỏ cờ "đã tắt bằng nút nguồn" (nếu còn).
if (fs.existsSync(STOP_FLAG_FILE)) {
  try {
    fs.rmSync(STOP_FLAG_FILE, { force: true });
    log('Bot được bật lại sau khi tắt bằng nút nguồn.');
  } catch (e) {
    log(`  ! Không xoá được cờ tắt ${STOP_FLAG_FILE}: ${e.message}`);
  }
}
await afterUpdateStartup();

try {
  const ui = await startUiServer({ preferredPort: config.uiPort, routes, log });
  uiPort = ui.port;
  log(`Giao diện quản lý: http://127.0.0.1:${uiPort}`);
} catch (e) {
  log(`  ! Không mở được giao diện: ${e.message}`);
}

loop().catch((e) => {
  log(`LỖI nghiêm trọng: ${e.message}`);
  if (holdingLock) releaseLock();
  process.exit(1);
});
