// Dùng chung cho index.mjs (chạy 1 lần), agent.mjs (chạy nền + giao diện), check.mjs.
import dotenv from 'dotenv';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DATA_DIR, DEFAULT_UI_PORT, ENV_FILE, ROOT } from './paths.mjs';

// Chạy tay: .env cạnh package.json. Bộ cài: C:\ProgramData\AZBotKpiFanpage\bot.env (AZ_BOT_ENV_FILE).
// Không phụ thuộc thư mục đang đứng khi chạy (Task Scheduler/shortcut).
dotenv.config({ path: ENV_FILE, quiet: true });

const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
export const VERSION = pkg.version;
export const HOST = os.hostname().slice(0, 100);

const num = (v, def) => (Number.isFinite(Number(v)) && String(v).trim() !== '' ? Number(v) : def);
const clamp = (v, [min, max]) => Math.min(max, Math.max(min, Math.round(v)));

/** Giới hạn các ô nhập ở giao diện (giây / giờ) - dùng chung cho đọc cấu hình và kiểm tra khi lưu. */
export const POLL_LIMITS = {
  pollSeconds: [15, 3600],
  pollSecondsOffHours: [60, 6 * 3600],
  /** Chu kỳ báo web KHI ĐANG QUÉT (giây) - ngắn để web theo dõi sát lượt quét, phát hiện bot treo / mất liên lạc sớm. */
  runningPollSeconds: [10, 600],
  signalWaitSeconds: [5, 55],
  updateCheckHours: [1, 168],
  /** Giữ nhật ký bao nhiêu ngày gần nhất (v1.1.3). */
  logKeepDays: [1, 365],
  /** Nghỉ giữa 2 Page khi quét (giây). */
  pageDelaySeconds: [0, 600],
  /** v1.1.5: chờ tối đa bao nhiêu giây khi mở 1 trang Facebook (quá thì dừng tải, thử lại 1 lần). */
  navTimeoutSeconds: [10, 120],
  /** v1.1.5: thời gian tối đa cho 1 Page (giây, 0 = không giới hạn). Quá thì bỏ các bước phụ, gửi phần đã đọc được. */
  pageBudgetSeconds: [0, 1800],
  /** v1.1.6: số tab quét song song. */
  scanConcurrency: [1, 3],
  /** v1.1.7: mở tab mới sau mỗi N Page của 1 tab (0 = tắt). */
  tabRecyclePages: [0, 100],
  /** Số phiên Facebook dự phòng tối đa. */
  fbBackupMax: [0, 10],
  /** Tự kiểm tra phiên Facebook mỗi N giờ khi rảnh (0 = tắt). */
  fbCheckHours: [0, 24],
  /** Bù Page thiếu ngày: tối đa bao nhiêu ngày (tính lùi từ ngày đã chốt mới nhất, mốc = ngày cũ nhất trong Workbase). */
  backfillMaxDays: [1, 120],
};
export const DEFAULT_UPDATE_REPO = 'tuannho0802/AZ_Workbase';

function buildConfig(env) {
  return {
    apiUrl: (env.AZ_API_URL || '').trim(),
    secret: (env.FANPAGE_KPI_BOT_SECRET || '').trim(),
    startHour: num(env.KPI_START_HOUR, 9),
    maxCatchup: num(env.MAX_CATCHUP_DAYS, 7),
    sendProvisional: env.SEND_PROVISIONAL === 'true',
    /**
     * Cách bot liên lạc với web (nhận lệnh "Quét" + báo Online):
     *  - interval: hỏi web định kỳ (POLL_SECONDS trong giờ làm việc T2-T6 08:45-18:45 VN, POLL_SECONDS_OFFHOURS ngoài giờ).
     *  - signal:   CHỜ TÍN HIỆU - giữ 1 kết nối tới web tối đa SIGNAL_WAIT_SECONDS giây, web có lệnh là trả về ngay
     *              (gần như tức thì), hết hạn thì nối lại. Ngoài giờ dùng chu kỳ ngoài giờ, trừ khi SIGNAL_ALL_DAY=true.
     *  - off:      TẮT liên lạc - không hỏi web, không nhận "Quét" từ web, chỉ tự quét theo lịch (web hiện Offline).
     */
    pollMode: ['interval', 'signal', 'off'].includes(env.POLL_MODE) ? env.POLL_MODE : 'interval',
    pollSeconds: clamp(num(env.POLL_SECONDS, 60), POLL_LIMITS.pollSeconds),
    pollSecondsOffHours: clamp(num(env.POLL_SECONDS_OFFHOURS, 900), POLL_LIMITS.pollSecondsOffHours),
    runningPollSeconds: clamp(num(env.RUNNING_POLL_SECONDS, 30), POLL_LIMITS.runningPollSeconds),
    signalWaitSeconds: clamp(num(env.SIGNAL_WAIT_SECONDS, 25), POLL_LIMITS.signalWaitSeconds),
    signalAllDay: env.SIGNAL_ALL_DAY === 'true',
    /**
     * Tự cập nhật: cứ UPDATE_CHECK_HOURS giờ hỏi GitHub Releases (tag bot-v<x.y.z>) của UPDATE_REPO.
     * Có bản mới + AUTO_UPDATE=true + bản cài prod (VPS) -> tự tải bộ cài, kiểm SHA256 rồi cài đè im lặng.
     * Bản local / chạy tay: chỉ báo có bản mới (cài đè cần hỏi quyền Administrator -> bấm "Cập nhật ngay").
     */
    /**
     * Cách quét Facebook:
     *  - fast (mặc định): đọc dữ liệu JSON trang đã nhận (HTML ban đầu + phản hồi khi cuộn), CHỈ mở reel khi thiếu giờ đăng
     *    (hoặc thiếu like/bình luận với clip trong khung giờ) -> nhanh hơn nhiều.
     *  - full: cách cũ, mở từng reel để đọc (chậm, dùng khi Facebook đổi dữ liệu làm cách nhanh không đọc được).
     */
    scanMode: env.SCAN_MODE === 'full' ? 'full' : 'fast',
    /** Chặn tải ảnh / video / font khi quét (không cần cho số liệu) -> trang nhẹ, cuộn nhanh. */
    scanBlockMedia: env.SCAN_BLOCK_MEDIA !== 'false',
    /** Clip trong khung giờ mà dữ liệu trang thiếu like / bình luận -> mở reel đó để đọc (false = để 0, nhanh hơn). */
    scanOpenForEngagement: env.SCAN_OPEN_FOR_ENGAGEMENT !== 'false',
    /** v1.1.1: quét thêm BÀI VIẾT (Post) trên dòng thời gian Page (cảm xúc / bình luận / chia sẻ, không có lượt xem). false = chỉ Reels / Video như v1.1.0. */
    scanPosts: env.SCAN_POSTS !== 'false',
    /** v1.1.3: tự xoá file nhật ký cũ hơn N ngày (mặc định 7). */
    logKeepDays: clamp(num(env.LOG_KEEP_DAYS, 7), POLL_LIMITS.logKeepDays),
    autoUpdate: env.AUTO_UPDATE !== 'false',
    updateCheckHours: clamp(num(env.UPDATE_CHECK_HOURS, 6), POLL_LIMITS.updateCheckHours),
    updateRepo: /^[\w.-]+\/[\w.-]+$/.test((env.UPDATE_REPO || '').trim()) ? env.UPDATE_REPO.trim() : DEFAULT_UPDATE_REPO,
    /** Nghỉ giữa 2 Page (giây, mặc định 15 từ v1.1.5; trước là 30) - quét dồn dập dễ bị Facebook nghi là bot và bắt xác minh. */
    pageDelaySeconds: clamp(num(env.PAGE_DELAY_SECONDS, 15), POLL_LIMITS.pageDelaySeconds),
    /**
     * v1.1.5 - QUÉT NHANH + CHỊU LỖI:
     *  - NAV_TIMEOUT_SECONDS (mặc định 25): mở 1 trang quá thời gian này -> dừng tải, thử lại 1 lần (bản cũ chờ cứng 60 giây, không thử lại).
     *  - PAGE_BUDGET_SECONDS (mặc định 360): 1 Page quá thời gian này -> bỏ các bước phụ còn lại (tab Video, bài viết, mở từng
     *    reel lấy thêm số), gửi phần đã đọc ở chế độ cập nhật (không xoá số liệu cũ). 0 = không giới hạn.
     *  - VIDEO_TAB: auto (mặc định) = lượt sáng / tối bỏ qua tab Video của Page mà 3 lần gần nhất tab Video không thêm được
     *    clip nào trong khung giờ (gần như toàn reel đã đọc ở tab Reels); cứ 6 lượt bỏ qua thì quét lại 1 lần, Tổng kết tuần /
     *    quét lại ngày / quét 1 Page luôn quét. always = luôn quét tab Video như bản cũ.
     *  - TAB_RECYCLE_PAGES (mặc định 8): mở tab trình duyệt mới sau mỗi N Page (tab Facebook dùng lâu ngốn RAM, chậm dần). 0 = tắt.
     */
    navTimeoutSeconds: clamp(num(env.NAV_TIMEOUT_SECONDS, 25), POLL_LIMITS.navTimeoutSeconds),
    pageBudgetSeconds: clamp(num(env.PAGE_BUDGET_SECONDS, 360), POLL_LIMITS.pageBudgetSeconds),
    videoTab: env.VIDEO_TAB === 'always' ? 'always' : 'auto',
    tabRecyclePages: clamp(num(env.TAB_RECYCLE_PAGES, 8), POLL_LIMITS.tabRecyclePages),
    /**
     * v1.1.6 - SCAN_CONCURRENCY (mặc định 2, 1-3): số tab quét SONG SONG (cùng 1 trình duyệt / phiên đăng nhập). 1 = như bản cũ.
     * Nhiều hơn 3 dễ bị Facebook giới hạn (tạm chặn) tài khoản quét.
     * ENGAGEMENT_OPEN: smart (mặc định) = lượt tạm tính / Tổng kết tuần không mở lại reel web đã có số chia sẻ; always = luôn mở.
     */
    scanConcurrency: clamp(num(env.SCAN_CONCURRENCY, 2), POLL_LIMITS.scanConcurrency),
    // v1.1.9: bỏ giới hạn số tab theo RAM (vd chạy 3 tab trên VPS 2 GB chỉ cài mỗi Tool) - tự chịu rủi ro thiếu RAM.
    scanIgnoreRam: env.SCAN_IGNORE_RAM === '1' || env.SCAN_IGNORE_RAM === 'true',
    engagementOpen: env.ENGAGEMENT_OPEN === 'always' ? 'always' : 'smart',
    /** Số phiên đăng nhập Facebook DỰ PHÒNG tối đa (tài khoản khác, dùng khi phiên chính bị đăng xuất / bắt xác minh). */
    fbBackupMax: clamp(num(env.FB_BACKUP_MAX, 3), POLL_LIMITS.fbBackupMax),
    /** Phiên đang dùng hỏng -> tự đổi sang phiên dự phòng còn tốt (false = dừng quét, chờ người xử lý). */
    autoSwitchSession: env.FB_AUTO_SWITCH !== 'false',
    /** Tự kiểm tra thật phiên Facebook mỗi N giờ khi bot rảnh (0 = chỉ kiểm tra trước mỗi lượt quét) - báo kết quả lên web. */
    fbCheckHours: clamp(num(env.FB_CHECK_HOURS, 3), POLL_LIMITS.fbCheckHours),
    /** Đồng bộ Page với web: Page mới thêm / còn thiếu số liệu -> tự kéo số liệu NEW_PAGE_DAYS ngày gần nhất (tới mốc đã gửi). */
    newPageBackfill: env.NEW_PAGE_BACKFILL !== 'false',
    /** Bù Page mới / thiếu ngày: tối đa N ngày gần nhất (mốc = ngày đã chốt cũ nhất trong Workbase). */
    backfillMaxDays: clamp(num(env.BACKFILL_MAX_DAYS, 60), POLL_LIMITS.backfillMaxDays),
    /** Lịch 2 lượt chính (giờ VN, 'off' = tắt lượt đó): sáng chốt ngày hôm qua, tối tạm tính hôm nay. */
    // v1.1.6: giờ sáng TỰ DO (kể cả trước 9:00) - quét trước giờ bắt đầu ngày KPI thì gửi tạm tính, lượt tối tự chốt lại.
    scheduleMorning: hhmm(env.SCHEDULE_MORNING, '09:00'),
    scheduleEvening: hhmm(env.SCHEDULE_EVENING, '18:00'),
    /**
     * v1.2.0 - TỔNG KẾT TUẦN: thứ (0 = CN ... 6 = T7) + giờ VN chạy lượt quét lại T2 -> T7 của tuần (chế độ cập nhật, không
     * ghi đè). Mặc định 23:59 Chủ nhật; giờ 'off' = tắt. Lỡ giờ (máy tắt / đang bận) -> chạy bù trong 36 giờ sau đó.
     */
    scheduleWeekly: hhmm(env.SCHEDULE_WEEKLY, '23:59'),
    scheduleWeeklyDay: clamp(num(env.SCHEDULE_WEEKLY_DAY, 0), [0, 6]),
    /** false = agent KHÔNG tự quét theo lịch, chỉ chạy khi bấm "Quét ngay" (web hoặc giao diện). */
    scheduleEnabled: env.SCHEDULE_ENABLED !== 'false',
    /** Cổng giao diện quản lý cục bộ (127.0.0.1). Trùng cổng thì agent tự lấy cổng rảnh kế tiếp. */
    uiPort: Math.min(65535, Math.max(1024, num(env.UI_PORT, DEFAULT_UI_PORT))),
    /** Chế độ trình duyệt: '' = tự chọn (ẩn khi chạy nền, hiện khi chạy tay/local), 'true' ẩn, 'false' hiện. */
    headless: env.HEADLESS ?? '',
  };
}

/** Cấu hình hiện tại. Là 1 object dùng chung: reloadConfig() sửa tại chỗ nên mọi nơi thấy giá trị mới ngay. */
export const config = buildConfig(process.env);

/** Giờ 'HH:MM' từ bot.env: trống -> mặc định; 'off' / sai -> tắt (''). */
/**
 * Lượt sáng CHỐT ngày KPI hôm qua, mà ngày KPI chỉ kết thúc lúc KPI_START_HOUR (9:00) -> giờ quét sáng sớm hơn thì tự dời về
 * đúng giờ bắt đầu ngày KPI (quét sớm chỉ được tính tạm tính và bỏ sót bài đăng tới 9:00).
 */
export function notBeforeStart(v, startHour = 9) {
  const m = /^(\d{2}):(\d{2})$/.exec(v ?? '');
  if (!m) return v;
  return Number(m[1]) * 60 + Number(m[2]) < startHour * 60 ? `${String(startHour).padStart(2, '0')}:00` : v;
}

function hhmm(v, def) {
  if (v === undefined || v === '') return def;
  const m = /^([01]?\d|2[0-3]):([0-5]\d)$/.exec(String(v).trim());
  return m ? `${m[1].padStart(2, '0')}:${m[2]}` : '';
}

/** Đọc lại file cấu hình (sau khi sửa ở giao diện) - ghi đè biến môi trường cũ. */
export function reloadConfig() {
  let parsed = {};
  try {
    parsed = dotenv.parse(fs.readFileSync(ENV_FILE, 'utf8').replace(/^\uFEFF/, ''));
  } catch {}
  for (const [k, v] of Object.entries(parsed)) process.env[k] = v;
  Object.assign(config, buildConfig(process.env));
  return config;
}

const sleepSync = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
/**
 * Đổi tên `tmp` -> `dest` (ghi đè). WINDOWS: phần mềm diệt virus / lập chỉ mục hay giữ file vừa ghi -> rename ném EPERM / EBUSY /
 * EACCES (CI windows-latest treo vì lỗi này giữa lượt quét song song). Thử lại vài lần (chờ 20-100 ms), vẫn bị giữ thì ghi thẳng.
 */
export function replaceFileSync(tmp, dest, { rename = fs.renameSync, attempts = 5 } = {}) {
  let last;
  for (let i = 0; i < attempts; i++) {
    try {
      rename(tmp, dest);
      return;
    } catch (e) {
      if (!['EPERM', 'EBUSY', 'EACCES'].includes(e?.code)) throw e;
      last = e;
      sleepSync(20 * (i + 1));
    }
  }
  try {
    fs.writeFileSync(dest, fs.readFileSync(tmp));
    fs.rmSync(tmp, { force: true });
  } catch {
    throw last;
  }
}

/**
 * v1.1.8 - SỐ TAB TỐI ĐA THEO RAM MÁY. Mỗi tab Facebook ngốn ~300-600 MB; lúc đổi tab có thêm 1 tab. VPS 2 GB (nhật ký 11/12: 2
 * tab + đổi tab -> Chromium sập, "Target page, context or browser has been closed") chỉ chạy được 1 tab an toàn.
 *  < 3,5 GB -> 1 tab · < 6 GB -> 2 tab · còn lại -> 3 tab. SCAN_IGNORE_RAM=1 = bỏ giới hạn này (tự chịu rủi ro).
 */
export function tabCapForRam(totalBytes = os.totalmem(), ignore = ['1', 'true'].includes(process.env.SCAN_IGNORE_RAM)) {
  if (ignore) return 3;
  const gb = totalBytes / 1024 ** 3;
  return gb < 3.5 ? 1 : gb < 6 ? 2 : 3;
}
export const ramGb = (totalBytes = os.totalmem()) => Math.round((totalBytes / 1024 ** 3) * 10) / 10;

/** Ghi các khoá vào file cấu hình (giữ nguyên dòng khác + chú thích), UTF-8 không BOM, rồi nạp lại. */
export function updateEnvFile(patch) {
  let lines = [];
  try {
    lines = fs.readFileSync(ENV_FILE, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/);
  } catch {}
  for (const [k, raw] of Object.entries(patch)) {
    if (raw === undefined) continue;
    const v = String(raw).replace(/[\r\n]/g, '').trim();
    // v1.1.6: khoá có thể bị lặp trong file (sửa tay / bản cũ) - dotenv lấy dòng CUỐI nên trước đây giao diện lưu vào dòng ĐẦU
    // mà bot vẫn chạy theo dòng cuối (vd đặt nghỉ 30 giây nhưng bot vẫn nghỉ 15). Giờ ghi dòng đầu và XOÁ các dòng trùng.
    const re = new RegExp(`^\\s*${k}\\s*=`);
    const i = lines.findIndex((l) => re.test(l));
    if (i >= 0) {
      lines[i] = `${k}=${v}`;
      lines = lines.filter((l, j) => j <= i || !re.test(l));
    } else lines.push(`${k}=${v}`);
  }
  while (lines.length && lines[lines.length - 1] === '') lines.pop();
  fs.mkdirSync(path.dirname(ENV_FILE), { recursive: true });
  const tmp = `${ENV_FILE}.tmp`;
  fs.writeFileSync(tmp, lines.join('\r\n') + '\r\n');
  replaceFileSync(tmp, ENV_FILE);
  return reloadConfig();
}

export { DATA_DIR, ENV_FILE };
export const STATE_FILE = path.join(DATA_DIR, 'state.json');
const LOCK_FILE = path.join(DATA_DIR, 'running.lock');
fs.mkdirSync(path.join(DATA_DIR, 'logs'), { recursive: true });

export const LOG_DIR = path.join(DATA_DIR, 'logs');

export const todayLogFile = () => path.join(DATA_DIR, 'logs', `${new Date().toISOString().slice(0, 10)}.log`);

export const log = (msg) => {
  const line = `[${new Date().toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}] ${msg}`;
  console.log(line);
  try {
    fs.appendFileSync(todayLogFile(), line + '\n');
  } catch {}
};

export const readState = () => {
  try {
    return JSON.parse(fs.readFileSync(STATE_FILE, 'utf8'));
  } catch {
    return {};
  }
};
/** Ghi state.json qua file tạm rồi đổi tên (v1.1.7): máy tắt / bot bị dừng giữa lúc ghi không để lại file hỏng. */
export const writeState = (patch) => {
  const tmp = `${STATE_FILE}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify({ ...readState(), ...patch }, null, 2));
  replaceFileSync(tmp, STATE_FILE);
};

/** Khoá để 2 tiến trình bot (agent + chạy tay) không quét chồng nhau. Khoá cũ hơn 3 giờ coi như hỏng. */
export function acquireLock() {
  try {
    const st = fs.statSync(LOCK_FILE);
    if (Date.now() - st.mtimeMs < 3 * 3600 * 1000) return false;
  } catch {}
  fs.writeFileSync(LOCK_FILE, String(process.pid));
  return true;
}
export const releaseLock = () => fs.rmSync(LOCK_FILE, { force: true });
/** Có lượt quét đang giữ khoá (còn hạn) - dùng khi tiến trình này KHÔNG giữ khoá -> lượt đó chạy ở tiến trình khác. */
export function lockHeld() {
  try {
    return Date.now() - fs.statSync(LOCK_FILE).mtimeMs < 3 * 3600 * 1000;
  } catch {
    return false;
  }
}

const VN_OFFSET_MS = 7 * 3600 * 1000;
/** T2-T6, 08:45-18:45 giờ VN (khớp khung giờ làm việc của backend). */
export function isVnWorkingHours(now = new Date()) {
  const d = new Date(now.getTime() + VN_OFFSET_MS);
  const day = d.getUTCDay();
  if (day === 0 || day === 6) return false;
  const min = d.getUTCHours() * 60 + d.getUTCMinutes();
  return min >= 8 * 60 + 45 && min < 18 * 60 + 45;
}

export const missingConfig = () => [!config.apiUrl && 'AZ_API_URL', !config.secret && 'FANPAGE_KPI_BOT_SECRET'].filter(Boolean);

export function assertConfig() {
  const missing = missingConfig();
  if (missing.length) throw new Error(`Thiếu ${missing.join(' và ')} trong file cấu hình ${ENV_FILE}.`);
}
