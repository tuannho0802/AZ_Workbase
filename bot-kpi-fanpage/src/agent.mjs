// AGENT chạy nền - cầu nối 2 chiều giữa máy chạy bot và web AZWorkbase (Vercel):
//   1) Cứ POLL_SECONDS giây (mặc định 60s trong giờ làm việc, 15 phút ngoài giờ) gửi heartbeat -> web hiện "Bot: Online".
//   2) Admin bấm "Quét ngay" trên trang Báo cáo KPI Fanpage -> heartbeat kế tiếp nhận lệnh -> bot quét và gửi số liệu.
//   3) Tự quét theo lịch: còn ngày KPI đã chốt chưa gửi (mỗi ngày sau 9:00, hoặc máy tắt mấy hôm) -> tự chạy bù.
//      Lỗi thì 60 phút sau thử lại.
// Chạy:  npm run agent   (hoặc bấm đúp chay-bot.cmd trên Windows)
import { ApiError, createApi } from './api.mjs';
import { acquireLock, assertConfig, config, HOST, isVnWorkingHours, log, releaseLock, VERSION } from './common.mjs';
import { hasSession } from './browser.mjs';
import { NotLoggedInError } from './facebook.mjs';
import { HOW_TO_LOGIN, IS_SERVICE } from './paths.mjs';
import { addDays, kpiDateOf, kpiWindow } from './kpi-time.mjs';
import { planDates, runScan } from './run.mjs';

const RETRY_AFTER_FAIL_MS = 60 * 60 * 1000;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

assertConfig();
const api = createApi(config.apiUrl, config.secret, { userAgent: `az-bot-kpi-fanpage/${VERSION} (${HOST})` });

let progress = '';
let stickyError = '';
let lastScheduleFailAt = 0;
let lastLoggedError = '';
let holdingLock = false;

const pollSeconds = () => (isVnWorkingHours() ? config.pollSeconds : config.pollSecondsOffHours);

/** 9:00 (giờ VN) kế tiếp = lúc bắt đầu ngày KPI sau ngày KPI hiện tại (luôn ở tương lai). */
const nextStart = (now = new Date()) => kpiWindow(addDays(kpiDateOf(now, config.startHour), 1), config.startHour).start;
const msUntilNextStart = (now = new Date()) => nextStart(now).getTime() - now.getTime();

/** Mốc lịch kế tiếp: còn ngày chưa gửi -> ngay bây giờ, ngược lại 9:00 sắp tới. */
function nextScheduledAt(now = new Date()) {
  if (!config.scheduleEnabled || !hasSession()) return undefined;
  if (planDates({ mode: 'catchup' }, now).finals.length) return now.toISOString();
  return nextStart(now).toISOString();
}

async function beat(status) {
  const msg = (progress || stickyError).slice(0, 300);
  const next = nextScheduledAt();
  return api.heartbeat({
    status,
    host: HOST,
    version: VERSION,
    pollSeconds: pollSeconds(),
    ...(msg ? { message: msg } : {}),
    ...(next ? { nextScheduledAt: next } : {}),
  });
}

async function execute({ mode, date, source, runId }) {
  if (!(holdingLock = acquireLock())) {
    const message = 'Bot đang bận (đang có 1 lượt quét khác chạy trên máy này).';
    log(message);
    if (runId) await api.finishRun(runId, { status: 'failed', message }).catch(() => {});
    return { status: 'failed', message };
  }
  const label = mode === 'date' ? `quét lại ngày ${date}` : mode === 'today' ? 'quét tạm tính hôm nay' : 'quét các ngày đã chốt còn thiếu';
  log(`== Bắt đầu ${label} (${source === 'web' ? 'Admin bấm "Quét ngay" trên web' : 'theo lịch'}) ==`);
  progress = 'Đang chuẩn bị quét';
  const timer = setInterval(() => beat('running').catch(() => {}), pollSeconds() * 1000);
  try {
    if (!runId) runId = await api.startRun({ source, mode, ...(date ? { date } : {}) }).catch(() => null);
    const result = await runScan({ api, mode, date, log, onProgress: (m) => (progress = m) });
    stickyError = '';
    if (runId) await api.finishRun(runId, result).catch((e) => log(`  ! Không báo được kết quả lên web: ${e.message}`));
    return result;
  } catch (e) {
    const message = e instanceof NotLoggedInError ? e.message : String(e.message).slice(0, 900);
    log(`LỖI: ${message}`);
    if (e instanceof NotLoggedInError) stickyError = `Facebook đã đăng xuất trên máy chạy bot. Đăng nhập lại: ${HOW_TO_LOGIN}.`;
    if (runId) await api.finishRun(runId, { status: 'failed', message }).catch(() => {});
    return { status: 'failed', message };
  } finally {
    clearInterval(timer);
    progress = '';
    releaseLock();
    holdingLock = false;
  }
}

function logErrorOnce(e) {
  const msg = e instanceof ApiError ? e.message : `Lỗi heartbeat: ${e.message}`;
  if (msg !== lastLoggedError) log(msg);
  lastLoggedError = msg;
}

async function loop() {
  log(`Agent bot KPI Fanpage v${VERSION} trên máy ${HOST} -> ${api.base}${IS_SERVICE ? ' (chạy nền bằng tác vụ Windows)' : ''}`);
  log(
    `Heartbeat mỗi ${config.pollSeconds}s (giờ làm việc) / ${config.pollSecondsOffHours}s (ngoài giờ). ` +
      `Tự quét theo lịch: ${config.scheduleEnabled ? `BẬT (sau ${config.startHour}:00 mỗi ngày)` : 'TẮT (chỉ quét khi bấm trên web)'}. Ctrl+C để dừng.`,
  );
  for (;;) {
    // Chưa đăng nhập Facebook trên máy này -> báo lên web (thẻ Bot hiện dòng này), không tự quét theo lịch cho tới khi đăng nhập.
    const loggedIn = hasSession();
    if (!loggedIn) stickyError = `Chưa đăng nhập Facebook trên máy chạy bot. Làm: ${HOW_TO_LOGIN}.`;
    else if (stickyError.startsWith('Chưa đăng nhập Facebook')) stickyError = '';
    try {
      const { job } = await beat('idle');
      if (lastLoggedError) log('Đã kết nối lại được web.');
      lastLoggedError = '';
      if (job) {
        await execute({ mode: job.mode, date: job.date, source: 'web', runId: job.id });
        continue; // báo "rảnh" ngay để web cập nhật + nhận yêu cầu tiếp theo nếu có
      }
    } catch (e) {
      logErrorOnce(e);
    }

    if (
      config.scheduleEnabled &&
      loggedIn &&
      Date.now() - lastScheduleFailAt > RETRY_AFTER_FAIL_MS &&
      planDates({ mode: 'catchup' }).finals.length
    ) {
      const r = await execute({ mode: 'catchup', source: 'schedule' });
      // Còn ngày chưa gửi được (Page lỗi, backend chưa chốt...) -> cũng chờ 60 phút, tránh quét Facebook liên tục.
      const done = r.status === 'success' && !planDates({ mode: 'catchup' }).finals.length;
      lastScheduleFailAt = done ? 0 : Date.now();
      if (!done) log('Lượt quét theo lịch chưa gửi đủ (xem lỗi ở trên), 60 phút nữa sẽ thử lại.');
      continue;
    }

    // Ngủ tới lần heartbeat kế tiếp, nhưng thức đúng lúc 9:00 nếu mốc đó tới sớm hơn.
    await sleep(Math.min(pollSeconds() * 1000, msUntilNextStart() + 30_000));
  }
}

const stop = () => {
  log('Dừng agent.');
  if (holdingLock) releaseLock();
  process.exit(0);
};
process.on('SIGINT', stop);
process.on('SIGTERM', stop);

loop().catch((e) => {
  log(`LỖI nghiêm trọng: ${e.message}`);
  if (holdingLock) releaseLock();
  process.exit(1);
});
