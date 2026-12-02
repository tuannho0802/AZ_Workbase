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
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { ApiError, createApi, normalizeApiUrl } from './api.mjs';
import { autostartSupported, getAutostart, setAutostart } from './autostart.mjs';
import { hasSession, SESSION_FILE } from './browser.mjs';
import {
  acquireLock,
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
  updateEnvFile,
  VERSION,
  writeState,
} from './common.mjs';
import { NotLoggedInError } from './facebook.mjs';
import { addDays, kpiDateOf, kpiWindow } from './kpi-time.mjs';
import { HOW_TO_LOGIN, IS_INSTALLED, IS_LEGACY_WINDOWS, IS_SERVICE, MODE, ROOT, STOP_FLAG_FILE, UI_PORT_FILE } from './paths.mjs';
import { checkForUpdate, cleanupUpdateTask, compareVersions, downloadUpdate, launchInstaller } from './updater.mjs';
import { planDates, runScan } from './run.mjs';
import { startUiServer, UiError } from './ui-server.mjs';

const RETRY_AFTER_FAIL_MS = 60 * 60 * 1000;
const makeApi = () => createApi(config.apiUrl, config.secret, { userAgent: `az-bot-kpi-fanpage/${VERSION} (${HOST})` });
let api = makeApi();

let progress = '';
let stickyError = '';
let lastScheduleFailAt = 0;
let lastLoggedError = '';
let holdingLock = false;
let busy = false;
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
/** Chu kỳ báo web (giây) để web tính Online/Offline. */
const reportedPoll = () => (useSignal() ? signalWait() + 10 : pollSeconds());
const updateDue = () => config.autoUpdate && Date.now() - lastUpdateCheckMs >= config.updateCheckHours * 3600_000;
const msUntilUpdateCheck = () => (config.autoUpdate ? Math.max(0, lastUpdateCheckMs + config.updateCheckHours * 3600_000 - Date.now()) : Infinity);
const nextStart = (now = new Date()) => kpiWindow(addDays(kpiDateOf(now, config.startHour), 1), config.startHour).start;
const msUntilNextStart = (now = new Date()) => nextStart(now).getTime() - now.getTime();

/** Mốc lịch kế tiếp: còn ngày chưa gửi -> ngay bây giờ, ngược lại 9:00 sắp tới. */
function nextScheduledAt(now = new Date()) {
  if (!config.scheduleEnabled || !hasSession()) return undefined;
  if (planDates({ mode: 'catchup' }, now).finals.length) return now.toISOString();
  return nextStart(now).toISOString();
}

function hbPayload(status) {
  const msg = (progress || stickyError).slice(0, 300);
  const next = nextScheduledAt();
  return {
    status,
    host: HOST,
    version: VERSION,
    pollSeconds: reportedPoll(),
    ...(msg ? { message: msg } : {}),
    ...(next ? { nextScheduledAt: next } : {}),
  };
}

async function beat(status) {
  try {
    const r = await api.heartbeat(hbPayload(status));
    lastHeartbeat = { at: new Date().toISOString(), ok: true, error: '' };
    return r;
  } catch (e) {
    lastHeartbeat = { at: new Date().toISOString(), ok: false, error: String(e.message) };
    throw e;
  }
}

const SOURCE_LABEL = { web: 'Admin bấm "Quét ngay" trên web', schedule: 'theo lịch', manual: 'bấm "Quét ngay" ở giao diện trên máy bot' };

async function execute({ mode, date, source, runId }) {
  if (!(holdingLock = acquireLock())) {
    const message = 'Bot đang bận (đang có 1 lượt quét khác chạy trên máy này).';
    log(message);
    if (runId) await api.finishRun(runId, { status: 'failed', message }).catch(() => {});
    return { status: 'failed', message };
  }
  busy = true;
  const label =
    mode === 'date'
      ? `quét lại ngày ${date}`
      : mode === 'backfill'
        ? `quét bù số liệu reel (cảm xúc / bình luận / chia sẻ) ngày ${date}`
        : mode === 'today'
          ? 'quét tạm tính hôm nay'
          : 'quét các ngày đã chốt còn thiếu';
  log(`== Bắt đầu ${label} (${SOURCE_LABEL[source] || source}) ==`);
  progress = 'Đang chuẩn bị quét';
  // Đang quét: báo web định kỳ (chế độ tắt liên lạc thì không báo).
  const timer = config.pollMode === 'off' ? null : setInterval(() => beat('running').catch(() => {}), (config.pollMode === 'interval' ? pollSeconds() : 60) * 1000);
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
    if (!runId) runId = await api.startRun({ source: source === 'schedule' ? 'schedule' : 'manual', mode, ...(date ? { date } : {}) }).catch(() => null);
    currentRunId = runId;
    runLog(`Bắt đầu ${label} (${SOURCE_LABEL[source] || source}) trên máy ${HOST}, bot v${VERSION}`);
    result = await runScan({ api, mode, date, runId, log: runLog, onProgress: (m) => (progress = m), report });
    stickyError = '';
    if (runId) await api.finishRun(runId, { ...result, logs: runLogs }).catch((e) => log(`  ! Không báo được kết quả lên web: ${e.message}`));
  } catch (e) {
    const message = e instanceof NotLoggedInError ? e.message : String(e.message).slice(0, 900);
    runLog(`LỖI: ${message}`);
    if (e instanceof NotLoggedInError) stickyError = `Facebook đã đăng xuất trên máy chạy bot. Đăng nhập lại: ${HOW_TO_LOGIN}.`;
    if (runId) await api.finishRun(runId, { status: 'failed', message, pages: report.pages, logs: runLogs }).catch(() => {});
    result = { status: 'failed', message };
  } finally {
    if (timer) clearInterval(timer);
    currentRunId = null;
    progress = '';
    releaseLock();
    holdingLock = false;
    busy = false;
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
    return `Liên lạc với web: CHỜ TÍN HIỆU (giữ kết nối tối đa ${config.signalWaitSeconds}s, có lệnh là chạy ngay)${config.signalAllDay ? ' cả ngày' : `, ngoài giờ làm việc ${config.pollSecondsOffHours}s/lần`}.`;
  return `Liên lạc với web: ${interval}.`;
}

/** 1 lần liên lạc với web theo chế độ đang chọn. Trả `job` (lệnh quét từ web) hoặc null. */
async function contactWeb() {
  if (!useSignal()) return (await beat('idle')).job;
  waitAbort = new AbortController();
  try {
    const r = await api.wait(hbPayload('idle'), signalWait(), waitAbort.signal);
    lastHeartbeat = { at: new Date().toISOString(), ok: true, error: '' };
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
  log(`Agent bot KPI Fanpage v${VERSION} trên máy ${HOST} -> ${api.base || '(chưa cấu hình)'}${IS_SERVICE ? ' (chạy nền bằng tác vụ Windows)' : ''}`);
  log(
    `${describeContact()} ` +
      `Tự quét theo lịch: ${config.scheduleEnabled ? `BẬT (sau ${config.startHour}:00 mỗi ngày)` : 'TẮT (chỉ quét khi bấm Quét ngay)'}. ` +
      `Tự kiểm tra bản mới: ${config.autoUpdate ? `mỗi ${config.updateCheckHours} giờ (${config.updateRepo})` : 'TẮT'}.`,
  );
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
    if (!loggedIn) stickyError = `Chưa đăng nhập Facebook trên máy chạy bot. Làm: ${HOW_TO_LOGIN}.`;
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
          await execute({ mode: job.mode, date: job.date, source: 'web', runId: job.id });
          continue;
        }
      } catch (e) {
        lastContactError = true;
        logErrorOnce(e instanceof ApiError ? e.message : `Lỗi liên lạc web: ${e.message}`);
      }
    }
    if (stopping) return;

    if (config.scheduleEnabled && loggedIn && Date.now() - lastScheduleFailAt > RETRY_AFTER_FAIL_MS && planDates({ mode: 'catchup' }).finals.length) {
      const r = await execute({ mode: 'catchup', source: 'schedule' });
      // Còn ngày chưa gửi được (Page lỗi, backend chưa chốt...) -> chờ 60 phút, tránh quét Facebook liên tục.
      const done = r.status === 'success' && !planDates({ mode: 'catchup' }).finals.length;
      lastScheduleFailAt = done ? 0 : Date.now();
      if (!done) log('Lượt quét theo lịch chưa gửi đủ (xem lỗi ở trên), 60 phút nữa sẽ thử lại.');
      continue;
    }

    if (updateDue()) {
      await checkUpdate();
      // Chỉ bản VPS (chạy nền bằng SYSTEM) tự cài đè; bản local cần hỏi quyền Administrator -> chờ bấm "Cập nhật ngay".
      if (update.newer && IS_SERVICE && !busy && !pendingLocal) await applyUpdate({ auto: true }).catch(() => {});
      continue;
    }

    // Chờ tín hiệu: kết nối lại ngay (chính lần chờ ở web đã giãn nhịp). Lỗi -> nghỉ 30 giây.
    // (web trả về quá nhanh - < 3 giây - thì nghỉ 5 giây, tránh gọi dồn dập)
    if (useSignal() && !lastContactError && Date.now() - contactStarted >= 3000) continue;
    const base = config.pollMode === 'off' ? 15 * 60 : useSignal() ? (lastContactError ? 30 : 5) : pollSeconds();
    // Ngủ tới lần liên lạc kế tiếp, nhưng thức đúng lúc 9:00 / tới hạn kiểm tra bản mới nếu sớm hơn.
    await sleep(Math.min(base * 1000, msUntilNextStart() + 30_000, msUntilUpdateCheck() + 1000));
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
      .reportStopped({ host: HOST, version: VERSION, pollSeconds: reportedPoll(), message: 'Bot đã TẮT bằng nút nguồn trên máy bot (không tự chạy lại).', claim: false })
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
    mode: MODE,
    service: IS_SERVICE,
    legacyWindows: IS_LEGACY_WINDOWS,
    envFile: ENV_FILE,
    uiPort,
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
      signalWaitSeconds: config.signalWaitSeconds,
      signalAllDay: config.signalAllDay,
      autoUpdate: config.autoUpdate,
      updateCheckHours: config.updateCheckHours,
      updateRepo: config.updateRepo,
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
    progress,
    stickyError,
    pendingLocal: !!pendingLocal,
    lastResult,
    lastSentFinal: readState().lastSentFinal ?? null,
    nextScheduledAt: nextScheduledAt() ?? null,
    facebook: { loggedIn: hasSession(), savedAt: fileTime(SESSION_FILE), loginRunning: !!loginProc, canLoginHere: !IS_SERVICE, howTo: HOW_TO_LOGIN },
    autostart: { supported: autostartSupported() },
  }),

  // Đọc trạng thái tác vụ Windows chậm (~1 giây) nên tách riêng, giao diện chỉ gọi khi mở trang / sau khi đổi.
  'GET /api/autostart': async () => ({ supported: autostartSupported(), state: autostartSupported() ? await getAutostart() : 'unknown' }),

  'GET /api/logs': async (_b, q) => ({ text: tailLog(Math.min(1000, Number(q.lines) || 250)) }),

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
    updateEnvFile(patch);
    api = makeApi();
    lastLoggedError = '';
    log(`Đã lưu cấu hình từ giao diện (${Object.keys(patch).join(', ') || 'không đổi gì'}).`);
    const test = missingConfig().length ? null : await testConnection();
    wake();
    return { ok: true, test };
  },

  'POST /api/scan': async (b) => {
    const mode = ['catchup', 'today', 'date', 'backfill'].includes(b.mode) ? b.mode : 'catchup';
    const needsDate = mode === 'date' || mode === 'backfill';
    if (needsDate && !/^\d{4}-\d{2}-\d{2}$/.test(b.date || '')) throw new UiError(400, 'Chọn ngày KPI');
    if (missingConfig().length) throw new UiError(400, 'Chưa cấu hình địa chỉ API + mã bí mật');
    if (!hasSession()) throw new UiError(400, `Chưa đăng nhập Facebook. ${HOW_TO_LOGIN}`);
    if (busy || pendingLocal) throw new UiError(409, 'Bot đang quét, chờ lượt này xong');
    pendingLocal = { mode, ...(needsDate ? { date: b.date } : {}) };
    wake();
    return { queued: true };
  },

  'POST /api/autostart': async (b) => ({ state: await setAutostart(!!b.enabled) }),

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

  'POST /api/login': async () => {
    if (IS_SERVICE)
      throw new UiError(400, `Bot đang chạy nền bằng tài khoản hệ thống nên không mở được cửa sổ đăng nhập từ đây. Làm: ${HOW_TO_LOGIN}.`);
    if (loginProc) throw new UiError(409, 'Cửa sổ đăng nhập đang mở');
    loginProc = spawn(process.execPath, [path.join(ROOT, 'src', 'login.mjs')], { env: process.env, windowsHide: false });
    loginProc.stdout.on('data', (d) => log(`[đăng nhập] ${String(d).trim()}`));
    loginProc.on('close', () => {
      loginProc = null;
      wake();
    });
    return { started: true };
  },

  'POST /api/check': async (b) => runCheck(!!b.facebook),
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
