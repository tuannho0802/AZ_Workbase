// 1 lượt quét: lấy danh sách Page từ web -> mở Facebook bằng trình duyệt của bot -> chia clip theo ngày KPI -> gửi lên web.
// Dùng chung cho `npm start/now/dry-run` (index.mjs) và agent (agent.mjs, khi Admin bấm "Quét ngay" hoặc tới lịch).
import { openBrowser } from './browser.mjs';
import { config, readState, writeState, ramGb, tabCapForRam } from './common.mjs';
import { readVerifiedInfo, sendVerified } from './verify-flag.mjs';
import { BrowserClosedError, checkFacebookSession, describeDiag, isBrowserClosedError, NotLoggedInError, readPageInfo, readVideo, scanPage, ThrottledError } from './facebook.mjs';
import * as fbSessions from './fb-sessions.mjs';
import { addDays, finalDatesToSend, kpiDateOf, kpiWindow, parseCount } from './kpi-time.mjs';
import { pageUrlForScan } from './share-link.mjs';
import { bogusPageName, namesMatch } from './nav.mjs';
import { weekDatesOf } from './schedule.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const STATUS_TEXT = { ok: 'bình thường', logged_out: 'bị đăng xuất', checkpoint: 'bị Facebook bắt xác minh', error: 'không kiểm tra được', missing: 'chưa đăng nhập' };
export const sessionStatusText = (st) => STATUS_TEXT[st] ?? st;

/** Bây giờ (giờ VN) còn trước giờ bắt đầu ngày KPI (vd trước 9:00): ngày KPI hiện tại vẫn là ngày lịch hôm qua. */
export const isBeforeKpiStart = (now = new Date(), h = config.startHour) => kpiDateOf(now, h) !== kpiDateOf(now, 0);

/** Số ngày từ `date` tới ngày KPI hiện tại (để cuộn sâu hơn khi quét lại ngày cũ). */
export function daysBack(date, now = new Date(), h = config.startHour) {
  const cur = kpiDateOf(now, h);
  let n = 0;
  for (let d = date; d < cur && n < 400; d = addDays(d, 1)) n++;
  return n;
}

/**
 * Mở tab mới trong cùng trình duyệt (giữ phiên đăng nhập), đóng tab cũ của `holder` (trình duyệt hoặc 1 tab quét song song).
 * Trả true nếu đã đổi. Lỗi -> giữ tab cũ.
 */
export async function recycleTab(holder, ctx = holder?.ctx ?? holder?.page?.context?.()) {
  const browser = holder;
  if (!ctx?.newPage) return false;
  try {
    const fresh = await ctx.newPage();
    const old = browser.page;
    browser.page = fresh;
    await old?.close?.().catch(() => {});
    return true;
  } catch {
    return false;
  }
}

/**
 * v1.1.9 - LỊCH SỬ BÀI VIẾT từng Page (state.json `postsHist`): { useless, skips }. Nhật ký 11/12: quét bài viết TB 37 giây / Page
 * (35% thời gian) nhưng 11/17 Page không có bài nào trong khung giờ (soi trực tiếp: các Page này chỉ đăng reel). Lượt hằng ngày bỏ
 * quét bài viết khi 3 lần LIỀN không có bài trong khung giờ; cứ 3 lượt bỏ thì quét lại 1 lần; Tổng kết tuần / quét tay luôn quét.
 */
export const POSTS_USELESS_AFTER = 3;
export const POSTS_RECHECK_EVERY = 3;
export const postsStore = {
  get: (id) => readState().postsHist?.[id] ?? null,
  set: (id, v) => writeState({ postsHist: { ...(readState().postsHist ?? {}), [id]: v } }),
};
export function shouldSkipPosts(hist, mode) {
  if (!VIDEO_SKIP_MODES.has(mode) || !hist) return false;
  return (hist.useless ?? 0) >= POSTS_USELESS_AFTER && (hist.skips ?? 0) < POSTS_RECHECK_EVERY;
}
/** Lịch sử bài viết sau 1 lượt quét Page. Lỗi / quá giờ -> giữ nguyên. */
export function nextPostsHist(hist, diag) {
  const h = { useless: hist?.useless ?? 0, skips: hist?.skips ?? 0 };
  const p = diag?.posts;
  if (!p?.enabled || p.error) return h;
  if (p.skipped === 'auto') return { ...h, skips: h.skips + 1 };
  return { useless: p.inWindow > 0 ? 0 : h.useless + 1, skips: 0 };
}

/** Nghỉ `ms` nhưng thôi ngay khi được yêu cầu dừng (nút "Dừng quét" trên máy bot). */
async function stoppableSleep(ms, shouldStop = () => false) {
  const until = Date.now() + ms;
  while (Date.now() < until && !shouldStop()) await sleep(Math.min(500, until - Date.now()));
}
const DEFAULT_DEPS = { openBrowser, scanPage, readVideo, readPageInfo, checkSession: checkFacebookSession, sessions: fbSessions, pageDelay: stoppableSleep, pageUrl: pageUrlForScan };

/**
 * v1.2.0: nhớ link chia sẻ đã mở ra link Page thật (state.json, `shareLinks`) -> web chưa sửa được link (trùng / backend cũ)
 * thì lượt sau khỏi mở lại link chia sẻ.
 */
export const shareLinkCache = {
  get: (from) => readState().shareLinks?.[from] ?? null,
  set: (from, to) => writeState({ shareLinks: { ...(readState().shareLinks ?? {}), [from]: to } }),
};

/**
 * v1.1.5 - LỊCH SỬ TAB VIDEO từng Page (state.json `videoTab`): { useless, skips }.
 *  - useless: số lần LIỀN tab Video không thêm được clip nào trong khung giờ (toàn reel đã đọc ở tab Reels / video cũ).
 *  - skips: số lượt đã bỏ qua tab Video kể từ lần quét tab gần nhất.
 */
export const VIDEO_TAB_USELESS_AFTER = 2;
export const VIDEO_TAB_RECHECK_EVERY = 6;
/** Các chế độ được phép bỏ tab Video (lượt hằng ngày). Tổng kết tuần / quét lại ngày / quét 1 Page / bù Page mới luôn quét đủ. */
const VIDEO_SKIP_MODES = new Set(['morning', 'catchup', 'today', 'evening']);

export const videoTabStore = {
  get: (id) => readState().videoTab?.[id] ?? null,
  set: (id, v) => writeState({ videoTab: { ...(readState().videoTab ?? {}), [id]: v } }),
};

/**
 * v1.1.7 - CLIP WEB ĐANG CÓ của các ngày `dates` (API quét bù): Map fanpageId -> Map ngày -> { ids, shares }.
 *  - ids: mọi reel / video web đang lưu (để không xoá nhầm khi lượt này đọc sót - xem `guardEntries`).
 *  - shares: reel web ĐÃ có số chia sẻ (v1.1.6 - lượt tạm tính / Tổng kết tuần không mở lại).
 * Lỗi / backend cũ ở ngày nào -> bỏ ngày đó (bot làm như bản cũ). Tối đa `maxDates` ngày (bù Page mới nhiều ngày thì bỏ qua).
 */
export async function loadWebClips(api, dates, { maxDates = 14 } = {}) {
  const out = new Map();
  if (!dates?.length || dates.length > maxDates || typeof api?.backfillTargets !== 'function') return out;
  for (const d of dates) {
    try {
      const r = await api.backfillTargets(d);
      for (const p of r?.pages ?? []) {
        const id = Number(p.fanpageId);
        if (!out.has(id)) out.set(id, new Map());
        const day = { ids: new Set(), shares: new Set() };
        for (const it of p.items ?? []) {
          if (it.postId) continue; // bài đăng nhập tay chưa thành clip KPI
          day.ids.add(String(it.externalId));
          if (it.missing === false) day.shares.add(String(it.externalId));
        }
        out.get(id).set(d, day);
      }
    } catch {
      // backend cũ / lỗi mạng -> không dùng dữ liệu web cho ngày này
    }
  }
  return out;
}

/** v1.1.6 (giữ cho tương thích): reel web đã có số chia sẻ của các ngày `dates` -> Map fanpageId -> Set externalId. */
export async function loadKnownShares(api, dates, log = () => {}) {
  const web = await loadWebClips(api, dates, { maxDates: 31 });
  const out = new Map();
  let n = 0;
  for (const [pid, byDate] of web)
    for (const d of dates) for (const x of byDate.get(d)?.shares ?? []) {
      if (!out.has(pid)) out.set(pid, new Set());
      out.get(pid).add(x);
      n++;
    }
  if (n) log(`Mở reel thông minh: ${n} reel đã có số chia sẻ trên web -> lượt này không mở lại (đọc lượt xem / cảm xúc / bình luận ngay trong danh sách).`);
  return out;
}

/**
 * v1.1.7 - CHỐNG MẤT CLIP: lượt quét TỰ ĐỘNG (sáng / tối / ngày thiếu / tạm tính) gửi chế độ ghi đè mà THIẾU reel web đang có của
 * ngày đó (thường do Facebook trả danh sách thiếu khi tải chậm / giới hạn tốc độ, hiếm khi do Page xoá reel) -> ngày đó gửi chế độ
 * CẬP NHẬT (giữ reel cũ, cập nhật reel đọc được). Quét lại tay 1 ngày / khoảng ngày / 1 Page vẫn ghi đè như cũ (web sao lưu trước).
 * Trả [{ date, missing: số reel web có mà lượt này không thấy }] các ngày phải chuyển sang cập nhật.
 */
export function guardEntries(entries, webDays) {
  const out = [];
  if (!webDays) return out;
  for (const e of entries) {
    if (e.merge) continue;
    const web = webDays.get(e.date);
    if (!web?.ids.size) continue;
    const seen = new Set(e.entry.clips.map((c) => String(c.externalId)));
    const missing = [...web.ids].filter((x) => !seen.has(x)).length;
    if (missing) {
      e.merge = true;
      out.push({ date: e.date, missing });
    }
  }
  return out;
}
const GUARD_MODES = new Set(['morning', 'catchup', 'evening', 'today']);
/** v1.2.1: lượt tự động hỏi web Page nào đã chốt đủ để bỏ qua (không quét bừa). */
const AUTO_SKIP_DONE_MODES = new Set(['morning', 'catchup', 'evening']);
/** Facebook chặn tạm: nghỉ cả lượt 3 phút x số lần bị chặn; quá 3 lần trong 1 lượt thì dừng lượt (giữ phần đã gửi). */
export const THROTTLE_COOLDOWN_MS = 3 * 60_000;
export const MAX_THROTTLE_EVENTS = 3;
/** v1.1.8: số Page LIỀN lỗi thì mở lại trình duyệt. */
export const FAIL_STREAK_REOPEN = 6;
/**
 * v1.2.3 - TRÌNH DUYỆT SẬP / TREO giữa lượt (nhật ký Tổng kết tuần 21/12, VPS 2 GB chạy 2 tab: sập 5 lần, mở lại hết 3 lần
 * -> cả lượt báo LỖI, 10/26 Page chưa quét; lịch thử lại 60 phút sau quét lại CẢ TUẦN -> sập tiếp, lặp mãi; 1 tab treo
 * "Ngọc Luxury" hơn 16 giờ):
 *  - Mỗi lần sập: GIẢM 1 tab cho phần còn lại của lượt (RAM là nguyên nhân hay gặp nhất), mở lại rồi quét tiếp.
 *  - Page đang quét lúc trình duyệt sập `PAGE_CRASH_LIMIT` lần (hoặc treo quá giờ) -> TẠM BỎ QUA Page đó, lượt chạy tiếp các
 *    Page khác; bot tự QUÉT BÙ riêng Page đó sau (1 tab, xem crash-retry.mjs) thay vì quét lại cả lượt.
 *  - Sập quá `MAX_CRASH_REOPENS` lần / lượt -> dừng GỌN: Page chưa quét chuyển sang quét bù, Page đã gửi giữ nguyên (không ném
 *    lỗi cả lượt như trước).
 *  - Mỗi Page có GIỚI HẠN CỨNG (ngân sách thời gian + `PAGE_HANG_GRACE_MS`): quá giờ = coi như treo -> mở lại trình duyệt.
 *  - Đóng trình duyệt có hạn giờ: Chromium treo không đóng được thì giết tiến trình.
 */
export const PAGE_CRASH_LIMIT = 2;
export const MAX_CRASH_REOPENS = 8;
export const PAGE_HANG_GRACE_MS = 8 * 60_000;
export const BROWSER_CLOSE_TIMEOUT_MS = 15_000;

/** Giới hạn cứng 1 Page (ms): ngân sách thời gian quét + thời gian gửi / dự phòng. Ngân sách 0 (không giới hạn) -> 30 phút. */
export function pageHangLimitMs(budgetSeconds = config.pageBudgetSeconds) {
  return budgetSeconds > 0 ? budgetSeconds * 1000 + PAGE_HANG_GRACE_MS : 30 * 60_000;
}

/** Chờ `promise` tối đa `ms`; quá giờ -> ném BrowserClosedError (đánh dấu `hang`) để mở lại trình duyệt. */
export async function withHangGuard(promise, ms, label) {
  let timer;
  const guard = new Promise((_, reject) => {
    timer = setTimeout(() => {
      const e = new BrowserClosedError(`Page "${label}" treo quá ${Math.round(ms / 60000)} phút (trình duyệt không phản hồi)`);
      e.hang = true;
      reject(e);
    }, ms);
  });
  promise.catch(() => {}); // lượt bị bỏ dở vì treo: lỗi về sau (khi trình duyệt bị đóng) không thành lỗi "unhandled"
  try {
    return await Promise.race([promise, guard]);
  } finally {
    clearTimeout(timer);
  }
}

/** Đóng trình duyệt tối đa `ms`; Chromium treo -> giết tiến trình (không để cả lượt đứng chờ mãi). */
export async function closeBrowserSafely(b, ms = BROWSER_CLOSE_TIMEOUT_MS) {
  if (!b) return;
  let timer;
  const closed = await Promise.race([
    Promise.resolve()
      .then(() => b.close?.())
      .then(() => true, () => true),
    new Promise((r) => {
      timer = setTimeout(() => r(false), ms);
    }),
  ]);
  clearTimeout(timer);
  if (!closed) {
    try {
      b.browser?.process?.()?.kill?.('SIGKILL');
    } catch {}
  }
}

/**
 * v1.1.7 - ĐIỀU TỐC kiểu AIMD (như TCP / Scrapy AutoThrottle): số tab chạy được `limit` (1..max) + hệ số nghỉ `factor` (1..4).
 *  - Facebook chặn tạm ("going too fast") hoặc 1 Page có >= 2 lần mở trang quá hạn -> GIẢM NỬA số tab, nghỉ gấp đôi.
 *  - Mỗi `cleanToRaise` Page sạch liền -> tăng 1 tab (tới max), nghỉ trở về dần mức đã cài.
 */
export function createThrottle(max, { cleanToRaise = 5 } = {}) {
  const t = {
    max: Math.max(1, max),
    limit: Math.max(1, max),
    factor: 1,
    clean: 0,
    events: 0,
    backoff(reason) {
      t.events++;
      t.clean = 0;
      const before = t.limit;
      t.limit = Math.max(1, Math.floor(t.limit / 2));
      t.factor = Math.min(4, t.factor * 2);
      return { before, after: t.limit, factor: t.factor, reason };
    },
    ok() {
      if (++t.clean < cleanToRaise) return null;
      t.clean = 0;
      if (t.limit >= t.max && t.factor === 1) return null;
      const before = t.limit;
      t.limit = Math.min(t.max, t.limit + 1);
      t.factor = Math.max(1, t.factor / 2);
      return { before, after: t.limit, factor: t.factor };
    },
  };
  return t;
}

/** v1.1.7: Page quét lâu nhất lần trước chạy TRƯỚC (LPT) -> các tab xong gần cùng lúc, không còn 1 Page chậm chạy một mình ở cuối. */
export const pageDurationStore = {
  get: () => readState().pageDurations ?? {},
  set: (id, ms) => writeState({ pageDurations: { ...(readState().pageDurations ?? {}), [id]: Math.round(ms) } }),
};
export function orderLongestFirst(items, durations) {
  return [...items].sort((a, b) => (durations[b.p.id] ?? 0) - (durations[a.p.id] ?? 0) || a.i - b.i);
}

/** Có bỏ tab Video của Page này không (theo lịch sử + chế độ quét + cấu hình VIDEO_TAB). */
export function shouldSkipVideoTab(hist, mode, setting = config.videoTab) {
  if (setting === 'always' || !VIDEO_SKIP_MODES.has(mode) || !hist) return false;
  return (hist.useless ?? 0) >= VIDEO_TAB_USELESS_AFTER && (hist.skips ?? 0) < VIDEO_TAB_RECHECK_EVERY;
}

/** Lịch sử tab Video sau 1 lượt quét Page (`diag` của scanPage). Tab lỗi -> giữ nguyên. */
export function nextVideoTabHist(hist, diag) {
  const h = { useless: hist?.useless ?? 0, skips: hist?.skips ?? 0 };
  const t = diag?.tabs?.find((x) => x.tab === 'videos');
  if (!t || t.error || t.skipped === 'budget') return h;
  if (t.skipped === 'auto') return { ...h, skips: h.skips + 1 };
  return { useless: t.inWindow > 0 ? 0 : h.useless + 1, skips: 0 };
}


/** Lời nhắn khi lượt quét dừng bằng tay (web nhận ra để KHÔNG báo sự cố). */
export const STOPPED_MSG = 'Đã dừng bằng tay (bấm "Dừng quét" trên máy bot)';

/**
 * Mở trình duyệt với phiên ĐANG DÙNG và KIỂM TRA THẬT phiên đó trước khi quét (v1.0.3): Facebook đăng xuất / bắt xác minh
 * thì KHÔNG quét (tránh ghi 0 đè số liệu như sự cố 07/12/2026). Còn phiên dự phòng tốt (và bật tự đổi) -> đổi sang phiên đó,
 * kiểm tra lại. Hết phiên dùng được -> ném NotLoggedInError. `onSession(check, sessionInfo)` báo kết quả cho agent (gửi web).
 */
export async function openVerifiedBrowser({ deps = DEFAULT_DEPS, log = console.log, onSession = () => {}, autoSwitch = config.autoSwitchSession } = {}) {
  const sessions = deps.sessions ?? fbSessions;
  const checkSession = deps.checkSession ?? checkFacebookSession;
  for (let attempt = 0; attempt < 12; attempt++) {
    const b = await deps.openBrowser();
    const chk = await checkSession(b.page);
    sessions.recordCheck?.(fbSessions.ACTIVE_ID, chk);
    onSession(chk);
    if (chk.status === 'ok') {
      log(`Phiên Facebook: bình thường${chk.accountId ? ` (tài khoản …${String(chk.accountId).slice(-4)})` : ''}.`);
      return b;
    }
    await b.close().catch(() => {});
    if (chk.status === 'error') throw new Error(chk.detail || 'Không kiểm tra được phiên Facebook');
    log(`! Phiên Facebook đang dùng ${sessionStatusText(chk.status)}: ${chk.detail}`);
    const cand = autoSwitch ? (sessions.backupCandidates?.() ?? []).find((c) => !fbSessions.BAD_STATUSES.has(c.lastCheck?.status)) : null;
    if (!cand)
      throw new NotLoggedInError(
        `Phiên Facebook ${sessionStatusText(chk.status)} (${chk.detail})${autoSwitch ? ' và không còn phiên dự phòng dùng được' : ''}. ` +
          'Không quét để giữ nguyên số liệu cũ. Mở Chromium (nút "Mở Chromium" / "Đăng nhập lại từ đầu" trong giao diện bot) để đăng nhập / xác minh lại, hoặc thêm phiên dự phòng.',
        chk.status,
      );
    sessions.promoteBackup(cand.id);
    log(`=> Đổi sang phiên dự phòng${cand.label ? ` "${cand.label}"` : ''} (tài khoản …${String(cand.accountId ?? '').slice(-4)}), kiểm tra lại...`);
  }
  throw new NotLoggedInError('Đổi phiên quá nhiều lần mà chưa có phiên dùng được.', 'logged_out');
}

/**
 * Các ngày cần quét theo chế độ:
 *  - catchup: các ngày ĐÃ CHỐT còn thiếu (từ lần gửi thành công cuối, tối đa MAX_CATCHUP_DAYS) (+ hôm nay tạm tính nếu SEND_PROVISIONAL=true)
 *  - today:   ngày KPI hiện tại (từ 9:00 hôm nay tới bây giờ, tạm tính)
 *  - date:    đúng 1 ngày KPI (chưa hết khung thì tính tới bây giờ, tạm tính)
 * Trả về { finals: [...], provisional: 'YYYY-MM-DD' | null }.
 */
export function planDates({ mode = 'catchup', date, dates } = {}, now = new Date(), state = readState()) {
  const h = config.startHour;
  const current = kpiDateOf(now, h);
  if (mode === 'today') return { finals: [], provisional: current };
  if (mode === 'date') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) throw new Error(`Ngày không hợp lệ: ${date}`);
    if (date > current) throw new Error(`Ngày KPI ${date} chưa bắt đầu (khung bắt đầu ${h}:00 ngày đó).`);
    return date === current ? { finals: [], provisional: date } : { finals: [date], provisional: null };
  }
  if (mode === 'weekly') {
    // TỔNG KẾT TUẦN (v1.2.0): T2 -> T7 của tuần (web / lịch gửi sẵn `dates`; thiếu thì lấy tuần chứa `date` / tuần hiện tại).
    const list = (dates?.length ? [...new Set(dates)] : weekDatesOf(date ?? current)).filter((d) => /^\d{4}-\d{2}-\d{2}$/.test(d) && d <= current).sort();
    if (!list.length) throw new Error('Tuần này chưa có ngày KPI nào để tổng kết');
    return { finals: list.filter((d) => d < current), provisional: list.includes(current) ? current : null };
  }
  if (mode === 'range' || mode === 'newpages') {
    // Danh sách ngày cụ thể (khoảng ngày chọn ở giao diện bot / các ngày kéo cho Page mới). Ngày đang diễn ra = tạm tính.
    const list = [...new Set(dates ?? [])].sort();
    if (!list.length) throw new Error('Chưa chọn ngày cần quét');
    const bad = list.find((d) => !/^\d{4}-\d{2}-\d{2}$/.test(d) || d > current);
    if (bad) throw new Error(`Ngày KPI không hợp lệ hoặc chưa bắt đầu: ${bad}`);
    return { finals: list.filter((d) => d < current), provisional: list.includes(current) ? current : null };
  }
  // Quét 1 Page (v1.0.9): không chọn ngày -> ngày KPI hôm qua (đã chốt) + hôm nay (tạm tính).
  if (mode === 'page') return planDates({ mode: 'range', dates: dates?.length ? dates : [addDays(current, -1), current] }, now, state);
  const finals = finalDatesToSend(now, state.lastSentFinal, config.maxCatchup, h);
  if (mode === 'morning') {
    // v1.1.6 - Lượt sáng TRƯỚC giờ bắt đầu ngày KPI (vd 07:00 khi ngày KPI 9:00 -> 9:00): ngày KPI "hôm qua" CHƯA kết thúc
    // (còn tới 9:00) -> gửi TẠM TÍNH ngày đó tới giờ quét + các ngày đã chốt còn thiếu. Lượt tối tự CHỐT lại ngày đó.
    if (isBeforeKpiStart(now, h)) return { finals, provisional: current, early: true };
    // Lượt SÁNG (v1.0.6): luôn chốt lại ngày KPI hôm qua (kể cả đã gửi) + các ngày đã chốt còn thiếu; không gửi tạm tính.
    const yesterday = addDays(current, -1);
    return { finals: [...new Set([...finals, yesterday])].sort(), provisional: null };
  }
  // v1.1.6 - Lượt TỐI theo lịch: tạm tính hôm nay + CHỐT các ngày còn thiếu (vd lượt sáng chạy trước 9:00 / lỗi) trong cùng 1 lần quét.
  if (mode === 'evening') return { finals, provisional: current };
  return { finals, provisional: config.sendProvisional ? current : null };
}

/** Các ngày từ `from` tới `to` (gồm 2 đầu), tối đa `max` ngày (giữ các ngày GẦN `to` nhất). */
export function dateRange(from, to, max = 31) {
  const out = [];
  for (let d = from; d <= to && out.length < 400; d = addDays(d, 1)) out.push(d);
  return out.slice(-max);
}

/** Gợi ý lý do khi 1 Page ra 0 clip (dựa trên chẩn đoán của scanPage). */
export function zeroClipHint(d) {
  if (!d) return 'không có chẩn đoán';
  const listed = d.tabs.reduce((a, t) => a + (t.listed || 0), 0);
  if (!listed) return 'không thấy video nào ở tab Reels và tab Video. Kiểm tra link Page đúng chưa, tài khoản Facebook của bot xem được Page không';
  if (d.noPublishTime && !d.older && !d.newer) return 'có video nhưng không đọc được giờ đăng (Facebook đổi giao diện?). Chạy "npm run scan-page" để xem chi tiết';
  if (d.older && !d.newer) return 'các video mới nhất đều đăng TRƯỚC khung giờ cần quét, tức Page không đăng clip trong ngày KPI này';
  if (d.newer && !d.older) return 'các video đều đăng SAU khung giờ cần quét';
  return 'không có video nào nằm trong khung giờ cần quét';
}

/**
 * Chạy 1 lượt quét. Trả về { status, message, dates, pagesOk, pagesFailed, pages }.
 * Ném NotLoggedInError nếu Facebook bị đăng xuất (người gọi báo lại cho web).
 * `runId`: gửi kèm mỗi lần ingest -> web ghi số liệu trước/sau vào "Chi tiết" của lượt đó.
 * `report.pages`: được điền DẦN từng Page (kể cả khi lượt bị lỗi giữa chừng) -> "Chi tiết" trên web
 *   biết Page nào OK/lỗi, bao nhiêu clip theo từng ngày KPI, follower đọc được, mất bao lâu.
 */
export async function runScan({
  api,
  mode = 'catchup',
  date,
  /** mode range / newpages: các ngày KPI cần quét. */
  dates,
  /** Chỉ quét các Page này (mode newpages: Page mới thêm / còn thiếu số liệu). */
  pageIds,
  /** mode page (v1.1.0): XÁC MINH cờ Nghi ngờ - đọc follower 2 lần, gửi web ghi đè số liệu đúng + gỡ cờ. */
  verify = false,
  /** v1.2.1 (quét lại ngày / khoảng ngày): replace = ghi đè (mặc định) | merge = bổ sung (giữ cũ) | missing = chỉ Page chưa chốt. */
  write = 'replace',
  runId,
  dryRun = false,
  log = console.log,
  onProgress = () => {},
  report = { pages: [] },
  /** Kết quả kiểm tra phiên Facebook (trước khi quét / khi nghi phiên hỏng) -> agent báo web. */
  onSession = () => {},
  /**
   * v1.1.7: trạng thái quét song song (giao diện bot hiện trực tiếp): { tabs, max, limit, active, factor, pausedUntil, done, total,
   * slots: [{ id, page, since } | { id, idle: 'waiting' | 'resting' | 'held' }] }. null = hết lượt.
   */
  onScanState = () => {},
  /** true = người dùng bấm "Dừng quét": dừng trước Page kế tiếp (Page đang quét dở vẫn quét xong, đã gửi thì giữ). */
  shouldStop = () => false,
  /** v1.2.3: số tab tối đa cho lượt này (quét bù Page bị bỏ qua vì trình duyệt sập -> 1 tab). */
  maxTabs = null,
  // Cho test thay trình duyệt / hàm quét Facebook bằng bản giả.
  deps: depsIn = {},
}) {
  const deps = { ...DEFAULT_DEPS, ...depsIn };
  const tabCapOf = () => Math.min(deps.tabCap ?? tabCapForRam(), maxTabs > 0 ? maxTabs : Infinity);
  const baseLog = log;
  if (mode === 'backfill') return runBackfill({ api, date, runId, dryRun, log, onProgress, report, deps, onSession, shouldStop });
  const now = new Date();
  const { finals, provisional } = planDates({ mode, date, dates }, now);
  const allDates = [...finals, ...(provisional ? [provisional] : [])];
  if (!allDates.length) {
    const msg = `Đã gửi đủ tới ngày ${readState().lastSentFinal}. Không có gì để quét.`;
    log(msg);
    return { status: 'success', message: msg, dates: [], pagesOk: 0, pagesFailed: [] };
  }
  log(`Ngày cần quét: ${[...finals, ...(provisional ? [provisional + ' (tạm tính)'] : [])].join(', ')}`);

  const allPages = await api.listPages();
  // Chặn nhầm: chế độ "1 Page" mà thiếu id thì KHÔNG được quét tất cả.
  if (mode === 'page' && !(Array.isArray(pageIds) && pageIds.length)) throw new Error('Chưa chọn Page cần quét');
  const only = Array.isArray(pageIds) && pageIds.length ? new Set(pageIds.map(Number)) : null;
  let pages = only ? allPages.filter((p) => only.has(Number(p.id))) : allPages;
  // Page mới CHƯA CÓ REEL (web đánh dấu): lượt sáng / quét bù ngày thiếu bỏ qua cho đỡ tốn thời gian; lượt tối (tạm tính
  // hôm nay), quét lại ngày chọn và Page được chọn đích danh vẫn quét -> có reel đầu tiên là tự hết dấu.
  if (!only && (mode === 'morning' || mode === 'catchup')) {
    const noReel = pages.filter((p) => p.noReels);
    if (noReel.length) {
      log(`Bỏ qua ${noReel.length} Page mới chưa có reel (lượt tối kiểm tra lại): ${noReel.map((p) => p.name).join(', ')}.`);
      pages = pages.filter((p) => !p.noReels);
    }
  }
  log(only ? `Lấy được ${allPages.length} Page Facebook từ web, quét ${pages.length} Page: ${pages.map((p) => p.name).join(', ')}.` : `Lấy được ${pages.length} Page Facebook từ web.`);

  // v1.2.1 - KHÔNG QUÉT BỪA: lượt sáng / bù ngày thiếu / tối (phần chốt) và "chỉ quét Page còn thiếu" hỏi web trước Page nào ĐÃ CÓ
  // số liệu CHỐT của ngày đó (máy khác / lượt trước đã quét đủ) -> bỏ, chỉ quét Page + ngày còn thiếu. Ngày tạm tính luôn quét.
  const checkDone = !dryRun && finals.length > 0 && (AUTO_SKIP_DONE_MODES.has(mode) || (write === 'missing' && (mode === 'date' || mode === 'range')));
  let doneByDate = null;
  if (checkDone) {
    try {
      const st = await api.finalStatus?.(finals);
      if (st) doneByDate = new Map(finals.map((d) => [d, new Set((st[d]?.final ?? []).map(Number))]));
    } catch (e) {
      log(`  ! Không hỏi được web Page nào đã đủ số liệu (${String(e.message).split('\n')[0]}) - quét như thường.`);
    }
  }
  /** Ngày cần quét của 1 Page: bỏ ngày đã chốt đủ trên web (ngày tạm tính luôn quét). */
  const pageDates = (p) => allDates.filter((d) => d === provisional || !doneByDate?.get(d)?.has(Number(p.id)));
  const origPages = pages;
  /** Ngày mà MỌI Page của lượt đều đã chốt trên web (không cần quét) -> vẫn dời mốc "đã gửi tới ngày". */
  const doneOnWeb = (d) => !!doneByDate?.get(d) && origPages.every((p) => doneByDate.get(d).has(Number(p.id)));
  const alreadyDone = doneByDate ? pages.filter((p) => !pageDates(p).length) : [];
  if (alreadyDone.length) {
    const names = alreadyDone.map((p) => p.name);
    log(`Web đã có số liệu CHỐT ${finals.join(', ')} của ${alreadyDone.length}/${pages.length} Page -> bỏ qua, không quét lại: ${names.slice(0, 10).join(', ')}${names.length > 10 ? ` (+${names.length - 10})` : ''}.`);
    pages = pages.filter((p) => pageDates(p).length);
    if (!pages.length) {
      const msg = `Mọi Page đã có số liệu chốt ${finals.join(', ')} trên web (${alreadyDone.length} Page) - không cần quét lại.`;
      log(msg);
      const lastDone = [...finals].reverse().find(doneOnWeb);
      if (lastDone && (mode === 'catchup' || mode === 'morning' || mode === 'evening') && (!readState().lastSentFinal || readState().lastSentFinal < lastDone))
        writeState({ lastSentFinal: lastDone, lastRunAt: new Date().toISOString() });
      return { status: 'success', message: msg, dates: allDates, pagesOk: 0, pagesFailed: [], alreadyDone: alreadyDone.length, pages: report.pages };
    }
  }
  if (!pages.length) {
    const msg = only ? 'Các Page cần quét không còn trong danh sách Page trên web (đã lưu trữ / xoá).' : 'Module Fanpage chưa có Page Facebook nào (chưa lưu trữ) để quét.';
    log(msg);
    return { status: 'success', message: msg, dates: allDates, pagesOk: 0, pagesFailed: [] };
  }

  const h = config.startHour;
  const from = kpiWindow(allDates[0], h).start;
  /** Mốc đầu cần đọc của 1 Page (Page chỉ thiếu ngày gần -> khỏi cuộn tới ngày cũ đã đủ). */
  const pageFrom = (p) => {
    const d = pageDates(p)[0];
    return d ? kpiWindow(d, h).start : from;
  };
  // v1.2.1: "Bổ sung" khi quét lại ngày / khoảng ngày -> gửi chế độ cập nhật (giữ reel / bài cũ), follower gửi riêng.
  const forceMerge = write === 'merge' && (mode === 'date' || mode === 'range');
  if (forceMerge) log('Chế độ BỔ SUNG: giữ nguyên reel / bài viết đã có, chỉ thêm / cập nhật mục đọc được.');
  const lastEnd = kpiWindow(allDates[allDates.length - 1], h).end;
  const to = lastEnd > now ? now : lastEnd;
  const failed = [];
  /** Page không liệt kê được video nào dù phiên Facebook bình thường -> KHÔNG gửi (giữ số cũ), không chặn mốc catchup. */
  const skipped = [];
  /** Page mới chưa có số liệu và chưa có reel / video nào -> đánh dấu "chưa có reel" (không phải lỗi), web bỏ qua kéo bù. */
  const noReelPages = [];
  const sent = new Set();
  // Quét lại ngày cũ: danh sách Reels mới nhất ở đầu -> cuộn sâu hơn theo số ngày lùi lại (tối đa ~40 lượt).
  // Bù Page mới (newpages) có thể lùi tới vài chục ngày -> cho cuộn sâu hơn (tối đa ~80 lượt cuộn ở chế độ nhanh).
  const weekly = mode === 'weekly';
  const scrollRounds = Math.max(weekly ? 12 : 0, 3 + Math.min(Math.max(allDates.length, daysBack(allDates[0], now, h) + 1), mode === 'newpages' ? 37 : 17));
  /** Tổng kết tuần: reel / bài viết gửi lên là mới, được cập nhật số liệu hay không đổi (server trả từng lần gửi). */
  const updateTotals = { clips: { added: 0, updated: 0, unchanged: 0 }, posts: { added: 0, updated: 0, unchanged: 0 } };
  const addUpdates = (into, u) => {
    for (const k of ['clips', 'posts']) for (const f of ['added', 'updated', 'unchanged']) into[k][f] += u?.[k]?.[f] ?? 0;
  };
  /** Ngày nào server xác nhận "đã chốt" ở MỌI lần gửi (để dời mốc lastSentFinal của chế độ catchup). */
  const finalByDate = Object.fromEntries(allDates.map((d) => [d, true]));
  let postsCreated = 0;

  /**
   * Gửi số liệu của 1 Page NGAY sau khi quét xong Page đó (mỗi ngày KPI 1 lần gửi) -> bài đăng mới hiện ở module
   * Fanpage trong lúc bot còn quét các Page khác; lượt bị lỗi giữa chừng cũng không mất số liệu các Page đã xong.
   * Server ghi đè theo (Page, ngày) nên gửi riêng từng Page không ảnh hưởng Page khác.
   */
  async function sendPage(p, entries, { merge = false, pageReport = null, log = baseLog } = {}) {
    for (const { date: d, entry, merge: entryMerge } of entries) {
      const m = merge || !!entryMerge;
      // merge (v1.1.1): quét bài viết lỗi -> KHÔNG ghi đè cả ngày (replace sẽ xoá các bài viết đã có), chỉ cập nhật / thêm clip gửi lên.
      const payload = { date: d, pages: [entry], ...(m ? { mode: 'merge' } : {}), ...(runId ? { runId } : {}) };
      if (dryRun) {
        log(`  [dry-run] Ngày ${d}: ${JSON.stringify(payload)}`);
        continue;
      }
      onProgress(`Đang gửi số liệu "${p.name}" ngày ${d}`);
      const r = await api.ingest(payload);
      sent.add(d);
      if (!r.isFinal) finalByDate[d] = false;
      const pr = r.pages?.[0];
      const sync = pr?.sync;
      if (sync) postsCreated += sync.postsCreated || 0;
      if (pr?.updates) {
        addUpdates(updateTotals, pr.updates);
        if (pageReport) addUpdates((pageReport.updates ??= { clips: { added: 0, updated: 0, unchanged: 0 }, posts: { added: 0, updated: 0, unchanged: 0 } }), pr.updates);
      }
      log(
        `  => Đã gửi ngày ${d} (${r.isFinal ? 'đã chốt' : 'tạm tính'}): ${pr?.clips ?? entry.clips.length} clip` +
          (sync ? `, bài đăng Fanpage: +${sync.postsCreated} mới, ${sync.postsUpdated} cập nhật${sync.postsSkipped ? `, bỏ qua ${sync.postsSkipped} bài nhập tay` : ''}` : '') +
          (pr?.skippedOutsideWindow ? `, bỏ ${pr.skippedOutsideWindow} clip ngoài khung giờ` : '') +
          (pr?.updates ? ` · ${describeUpdates(pr.updates)}` : ''),
      );
    }
  }

  /** Chỉ gửi follower (Page không có reel). Lỗi / backend bản cũ chưa có API -> ghi nhật ký, không làm hỏng lượt quét. */
  async function sendFollowers(p, followers, log = baseLog) {
    if (dryRun) return log(`  [dry-run] "${p.name}": follower ${followers}`);
    try {
      const r = await api.sendFollowers({ fanpageId: p.id, followers });
      log(`  => Follower ${followers}: ${r?.followers === 'held' ? 'thay đổi bất thường, web chờ lần quét sau xác nhận' : 'đã gửi'}`);
    } catch (e) {
      log(`  ! Không gửi được follower của "${p.name}": ${String(e.message).split('\n')[0]}`);
    }
  }

  // v1.1.6 - MỞ REEL THÔNG MINH: lượt TẠM TÍNH / Tổng kết tuần không mở lại reel mà web ĐÃ có số chia sẻ (backend giữ số cũ khi
  // không gửi `shares`) - chỉ đọc lượt xem / cảm xúc / bình luận ngay trong danh sách. Lượt CHỐT ngày vẫn mở đủ để số chính xác.
  const smartDates = config.engagementOpen === 'always' ? [] : allDates.filter((d) => weekly || d === provisional);
  // v1.1.7: lượt TỰ ĐỘNG cần biết clip web đang có để chống xoá nhầm (guardEntries).
  const guard = GUARD_MODES.has(mode) && !dryRun;
  baseLog(
    `Cài đặt lượt này: nghỉ ${config.pageDelaySeconds} giây giữa 2 Page, ${Math.max(1, Math.min(config.scanConcurrency, tabCapOf(), pages.length))} tab song song, ` +
      `chờ mở trang ${config.navTimeoutSeconds} giây, tối đa ${config.pageBudgetSeconds || '∞'} giây / Page, tab Video ${config.videoTab === 'always' ? 'luôn quét' : 'tự bỏ khi vô ích'}, ` +
      `mở reel ${config.engagementOpen === 'always' ? 'luôn' : 'thông minh'}.`,
  );
  const webClips = await loadWebClips(api, [...new Set([...smartDates, ...(guard ? allDates : [])])].sort());
  const knownShares = new Map();
  for (const [pid, byDate] of webClips) {
    const set = new Set(smartDates.flatMap((d) => [...(byDate.get(d)?.shares ?? [])]));
    if (set.size) knownShares.set(pid, set);
  }
  const knownCount = [...knownShares.values()].reduce((a, x) => a + x.size, 0);
  if (knownCount) baseLog(`Mở reel thông minh: ${knownCount} reel đã có số chia sẻ trên web -> lượt này không mở lại (đọc lượt xem / cảm xúc / bình luận ngay trong danh sách).`);

  let browser = await openVerifiedBrowser({ deps, log: baseLog, onSession });
  /** Phiên hỏng giữa lượt -> đóng trình duyệt, đổi phiên dự phòng (nếu có) rồi mở lại. Không còn phiên -> ném lỗi. */
  const reopen = async () => {
    await closeBrowserSafely(browser);
    browser = null;
    browser = await openVerifiedBrowser({ deps, log: baseLog, onSession });
  };

  /**
   * Quét + gửi 1 Page bằng tab `slot.page`. `log` = nhật ký của Page (chạy song song thì gom lại, in liền 1 khối khi xong).
   * Ném NotLoggedInError khi phiên Facebook hỏng (người gọi đổi phiên rồi quét lại Page này).
   */
  async function scanOne(p, i, slot, log) {
    log(`Quét "${p.name}"...`);
    onProgress(`Đang quét "${p.name}" (${i + 1}/${pages.length})`);
    const t0 = Date.now();
    // v1.2.0: link CHIA SẺ (facebook.com/share/..., fb.me/...) không ghép được tab Reels / Video -> mở ra link Page thật,
    // quét bằng link đó và báo web sửa lại link trong module Fanpage.
    let pageUrl = p.url;
    let urlFixed = null;
    try {
      const r = await deps.pageUrl(slot.page, p, { api, log, cache: shareLinkCache, dryRun });
      pageUrl = r.url;
      urlFixed = r.fixed;
    } catch (e) {
      if (e instanceof NotLoggedInError) throw e;
      if (isBrowserClosedError(e)) throw new BrowserClosedError(String(e.message).split('\n')[0]);
      const error = `Link Page lỗi: ${String(e.message).split('\n')[0]}`;
      report.pages.push({ fanpageId: p.id, name: String(p.name).slice(0, 200), ok: false, error: error.slice(0, 500), durationMs: Date.now() - t0 });
      failed.push(p.name);
      log(`  ! ${error}`);
      return;
    }
    let scanned;
    /** Danh sách trống nhưng phiên Facebook đã kiểm tra là TỐT -> follower đọc được là thật. */
    let sessionOk = false;
    try {
      const vHist = videoTabStore.get(p.id);
      const skipVideoTab = shouldSkipVideoTab(vHist, mode);
      const pHist = postsStore.get(p.id);
      const skipPosts = shouldSkipPosts(pHist, mode);
      const known = knownShares.get(Number(p.id));
      const skipEngagement = known?.size ? (id, at) => known.has(String(id)) && smartDates.includes(kpiDateOf(at, h)) : null;
      scanned = await deps.scanPage(slot.page, pageUrl, pageFrom(p), to, { scrollRounds, log, skipVideoTab, skipPosts, ...(skipEngagement ? { skipEngagement } : {}) });
      if (!dryRun && scanned?.diag) {
        videoTabStore.set(p.id, nextVideoTabHist(vHist, scanned.diag));
        postsStore.set(p.id, nextPostsHist(pHist, scanned.diag));
      }
      // Cả 2 tab trống -> kiểm tra phiên ngay: hỏng thì coi như bị đăng xuất (đổi phiên / dừng), KHÔNG ghi 0.
      if (scanned.diag?.emptyList) {
        const chk = await deps.checkSession(slot.page);
        deps.sessions.recordCheck?.(fbSessions.ACTIVE_ID, chk);
        onSession(chk);
        if (chk.status === 'logged_out' || chk.status === 'checkpoint') throw new NotLoggedInError(`Phiên Facebook ${sessionStatusText(chk.status)}: ${chk.detail}`, chk.status);
        sessionOk = chk.status === 'ok';
      }
    } catch (e) {
      if (e instanceof NotLoggedInError) throw e;
      if (isBrowserClosedError(e)) throw new BrowserClosedError(String(e.message).split('\n')[0]);
      const error = String(e.message).split('\n')[0];
      report.pages.push({ fanpageId: p.id, name: String(p.name).slice(0, 200), ok: false, error: error.slice(0, 500), durationMs: Date.now() - t0 });
      failed.push(p.name);
      log(`  ! Lỗi khi quét "${p.name}": ${error}`);
      slot.needFresh = true;
      return;
    }
    // Quét riêng 1 Page: đọc luôn ngày tạo Page (tuổi Page) cho web đánh giá follower đột biến. Phụ trợ, lỗi thì bỏ qua.
    let verified = null;
    if (mode === 'page' && !dryRun && verify) {
      // XÁC MINH: đọc follower 2 lần (tải lại trang) -> web ghi đè số liệu bằng số này + gỡ cờ Nghi ngờ.
      log(`  Xác minh follower "${p.name}" (đọc 2 lần)...`);
      const info = await readVerifiedInfo(deps.readPageInfo, slot.page, pageUrl, { log }).catch((e) => {
        log(`  ! Không đọc được thông tin Page để xác minh: ${String(e.message).split('\n')[0]}`);
        return null;
      });
      if (info) {
        if (info.createdDate) log(`  Page tạo ngày ${info.createdDate}.`);
        const r = await sendVerified(api, { fanpageId: p.id, followers: info.followers, createdDate: info.createdDate });
        log(`  => Xác minh follower ${info.followers ?? 'không đọc được'}: ${r.note}.`);
        if (r.ok) verified = info.followers;
        else if (info.createdDate) await api.sendFollowers({ fanpageId: p.id, pageCreatedDate: info.createdDate }).catch(() => {});
      }
    } else if (mode === 'page' && !dryRun) {
      const info = await deps.readPageInfo(slot.page, pageUrl).catch(() => null);
      if (info?.createdDate) {
        log(`  Page tạo ngày ${info.createdDate}.`);
        await api.sendFollowers({ fanpageId: p.id, pageCreatedDate: info.createdDate }).catch((e) => log(`  ! Không gửi được ngày tạo Page: ${String(e.message).split('\n')[0]}`));
      }
    }
    const { clips, diag } = scanned;
    if ((diag?.nav?.timeouts ?? 0) >= 2) slot.needFresh = slot.pressure = true;
    // v1.1.5: tên Page trên Facebook khác hẳn tên trong Workbase -> link Page có thể trỏ nhầm sang Page khác.
    const nameMismatch = diag?.fbName && !bogusPageName(diag.fbName) && !namesMatch(p.name, diag.fbName) ? diag.fbName : null;
    if (nameMismatch) log(`  ! Tên Page trên Facebook là "${nameMismatch}", khác tên "${p.name}" trong Workbase -> kiểm tra lại link Page (có thể trỏ nhầm Page khác).`);
    // Đã xác minh -> dùng số đã xác minh (đọc 2 lần) cho số liệu lượt này, không dùng số đọc 1 lần lúc cuộn video.
    const followers = verified ?? scanned.followers;
    // Page không có reel: không gửi clip (tránh ghi 0), nhưng follower vẫn phải cập nhật - nếu không số cũ / sai bị giữ mãi.
    // Tổng kết tuần KHÔNG ghi đè follower (chỉ cập nhật reel / bài viết).
    if (diag?.emptyList && sessionOk && followers != null && verified == null && !weekly) await sendFollowers(p, followers, log);
    if (diag?.emptyList && (p.noReels || p.lastDate === null)) {
      const error = 'Page mới - chưa có reel / video nào. Đánh dấu "chưa có reel": bỏ qua kéo bù, lượt quét tối kiểm tra lại.';
      report.pages.push({ fanpageId: p.id, name: String(p.name).slice(0, 200), ok: false, noReels: true, error, durationMs: Date.now() - t0, diag: describeDiag(diag).slice(0, 500) });
      noReelPages.push(p.name);
      log(`  - "${p.name}": ${error}`);
      return;
    }
    if (diag?.emptyList) {
      const error = 'Không thấy video nào ở tab Reels lẫn tab Video (phiên Facebook vẫn bình thường). KHÔNG gửi để giữ nguyên số liệu cũ - kiểm tra link Page / Page bị ẩn.';
      report.pages.push({ fanpageId: p.id, name: String(p.name).slice(0, 200), ok: false, skipped: true, error, durationMs: Date.now() - t0, diag: describeDiag(diag).slice(0, 500) });
      skipped.push(p.name);
      log(`  ! "${p.name}": ${error}`);
      return;
    }
    const perDate = [];
    const entries = [];
    // Ngày reel đầu tiên của Page (web đã biết, hoặc lần quét này vừa thấy hết danh sách): ngày trước đó không có số liệu
    // -> KHÔNG gửi (khỏi ghi 0 clip / "Chưa đạt" cho những ngày Page chưa đăng gì).
    const seenFirst = scanned.firstReelAt ? kpiDateOf(scanned.firstReelAt, h) : null;
    const firstReelDate = [p.firstReelDate, seenFirst].filter(Boolean).sort()[0] ?? null;
    const myDates = pageDates(p);
    if (myDates.length < allDates.length) log(`  (web đã có số liệu chốt ${allDates.filter((d) => !myDates.includes(d)).join(', ')} của Page này -> chỉ gửi ${myDates.join(', ')})`);
    const beforeFirst = firstReelDate ? myDates.filter((d) => d < firstReelDate) : [];
    if (beforeFirst.length) log(`  (Page đăng reel đầu tiên ngày ${firstReelDate}: bỏ ${beforeFirst.length} ngày trước đó - không có số liệu)`);
    for (const d of myDates) {
      if (firstReelDate && d < firstReelDate) continue;
      const { start, end } = kpiWindow(d, h);
      const dayClips = clips.filter((c) => new Date(c.publishedAt) >= start && new Date(c.publishedAt) < end);
      // Follower chỉ đọc được số HIỆN TẠI -> chỉ gắn cho ngày mới nhất trong lần chạy.
      const isLatest = d === myDates[myDates.length - 1];
      entries.push({ date: d, entry: { fanpageId: p.id, ...(isLatest && followers != null && !weekly ? { followers } : {}), clips: dayClips } });
      perDate.push({ date: d, clips: dayClips.length, views: dayClips.reduce((a, c) => a + (c.views || 0), 0) });
    }
    // v1.1.7: không để lượt quét tự động XOÁ reel web đang có chỉ vì lần này Facebook trả danh sách thiếu.
    const guarded = guard && !weekly ? guardEntries(entries, webClips.get(Number(p.id))) : [];
    for (const g of guarded) log(`  (ngày ${g.date}: web có ${g.missing} reel mà lần này không thấy -> gửi chế độ cập nhật, GIỮ reel đó; Page xoá reel thật thì quét lại tay ngày đó)`);
    const diagText = describeDiag(diag);
    const postCount = clips.filter((c) => c.kind === 'post').length;
    log(`  -> ${clips.length} clip${postCount ? ` (gồm ${postCount} bài viết)` : ''} trong khoảng cần quét (${perDate.map((x) => `${x.date}: ${x.clips}`).join(', ')}), follower: ${followers ?? 'không đọc được'}`);
    log(`     Chẩn đoán: ${diagText}`);
    if (!clips.length) log(`     (0 clip: ${zeroClipHint(diag)})`);
    const pageReport = {
      fanpageId: p.id,
      name: String(p.name).slice(0, 200),
      ok: true,
      clipsFound: clips.length,
      followers: followers ?? null,
      durationMs: Date.now() - t0,
      perDate,
      // Cảnh báo tên Page đặt TRONG dòng chẩn đoán (backend chặn field lạ -> field mới sẽ làm mất cả "Chi tiết" lượt quét).
      diag: `${nameMismatch ? `⚠ Tên trên Facebook: "${nameMismatch}" - kiểm tra link Page · ` : ''}${diagText}`.slice(0, 500),
      ...(seenFirst ? { firstReelDate: seenFirst } : {}),
      ...(urlFixed ? { urlFixed } : {}),
    };
    report.pages.push(pageReport);
    // v1.1.5: đọc THIẾU (tab lỗi / bỏ qua, bài viết lỗi, quá giới hạn thời gian) -> gửi chế độ CẬP NHẬT để không xoá clip / bài
    // đã có mà lượt này không đọc tới. Chế độ cập nhật không ghi follower -> gửi follower riêng.
    const partial = !!(diag?.partial || diag?.posts?.error || diag?.tabs?.some((t) => t.error || t.skipped));
    if (partial && !weekly) {
      const autoOnly = !diag?.posts?.error && !diag?.budgetHit && !diag?.tabs?.some((t) => t.error || t.skipped === 'budget');
      log(autoOnly ? '  (bỏ qua phần không cần quét -> gửi chế độ cập nhật, giữ nguyên số liệu cũ của phần đó)' : '  (đọc chưa đủ mọi phần của Page -> gửi chế độ cập nhật, giữ nguyên số liệu cũ không đọc tới)');
    }
    try {
      // Tổng kết tuần: luôn gửi chế độ CẬP NHẬT (merge) - không xoá reel / bài viết đã có, chỉ cập nhật / thêm mục đọc được.
      await sendPage(p, entries, { merge: weekly || partial || forceMerge, pageReport, log });
      // Chế độ cập nhật không ghi follower -> gửi riêng (khi ngày mang follower bị chuyển sang cập nhật).
      const followerMerged = !partial && entries.some((e) => e.merge && e.entry.followers != null);
      if ((partial || followerMerged || forceMerge) && !weekly && followers != null && verified == null && entries.length) await sendFollowers(p, followers, log);
    } catch (e) {
      const error = `Quét xong nhưng gửi số liệu lỗi: ${String(e.message).split('\n')[0]}`;
      Object.assign(pageReport, { ok: false, error: error.slice(0, 500) });
      failed.push(p.name);
      log(`  ! ${error}`);
    }
  }

  // ===== v1.1.6: QUÉT SONG SONG N tab (SCAN_CONCURRENCY, mặc định 2) cùng 1 trình duyệt / phiên đăng nhập =====
  // Mỗi tab tự nghỉ PAGE_DELAY_SECONDS giữa 2 Page của nó. Chạy song song thì nhật ký từng Page gom lại và in liền 1 khối khi
  // Page xong (không lẫn dòng giữa các Page). Phiên Facebook hỏng ở 1 tab -> mọi tab dừng nhận Page mới, đổi phiên (nếu có dự
  // phòng) rồi quét tiếp từ Page dở.
  // v1.1.7: ĐIỀU TỐC (createThrottle) - Facebook chặn tạm / mở trang quá hạn -> giảm nửa số tab, nghỉ gấp đôi, cả lượt dừng nhận
  // Page mới một lúc; Page sạch liền -> tăng dần lại. Page lâu nhất lần trước chạy trước (orderLongestFirst).
  const ramCap = tabCapOf();
  let wantTabs = Math.max(1, Math.min(config.scanConcurrency, ramCap, pages.length));
  if (maxTabs > 0 && config.scanConcurrency > maxTabs && maxTabs < (deps.tabCap ?? tabCapForRam()))
    baseLog(`Lượt quét bù Page bị bỏ qua: chạy ${ramCap} tab cho nhẹ máy.`);
  else if (config.scanConcurrency > ramCap)
    baseLog(`Máy có ${ramGb()} GB RAM -> chỉ chạy ${ramCap} tab (cài ${config.scanConcurrency} tab): nhiều tab Facebook trên máy ít RAM làm Chromium sập giữa lượt.`);
  else if (config.scanIgnoreRam && deps.tabCap == null && wantTabs > tabCapForRam(undefined, false))
    baseLog(`Đã BỎ giới hạn theo RAM: chạy ${wantTabs} tab trên máy ${ramGb()} GB RAM (trình duyệt sập thì bot tự giảm số tab, tạm bỏ qua Page gây sập và quét bù Page đó sau).`);
  const durations = pageDurationStore.get();
  let queue = pages.map((p, i) => ({ p, i }));
  let throttle = null;
  const cooldownMs = deps.throttleCooldownMs ?? THROTTLE_COOLDOWN_MS;
  let pauseUntil = 0;
  let started = 0;
  let stoppedAt = null;
  let sessionError = null;
  let throttledOut = null;
  let reopens = 0;
  /** v1.2.3: số lần trình duyệt sập / treo trong lượt; số lần sập của từng Page; Page tạm bỏ qua (quét bù sau). */
  let crashReopens = 0;
  const pageCrashes = new Map();
  const deferred = [];
  const deferPage = (p, reason) => {
    if (deferred.some((d) => d.id === p.id)) return;
    deferred.push({ id: p.id, name: p.name, reason });
    failed.push(p.name);
    report.pages.push({ fanpageId: p.id, name: String(p.name).slice(0, 200), ok: false, error: `Tạm bỏ qua (${reason}) - bot tự quét bù sau`.slice(0, 500), durationMs: 0 });
  };
  let finished = 0;
  let failStreak = 0;
  const tick = () => new Promise((r) => setTimeout(r, 200));
  /** Page web vừa chia thêm cho máy này (so với đầu lượt). Chỉ lượt quét mọi Page; tối đa 3 lần hỏi / lượt; lỗi -> không thêm. */
  let rechecks = 0;
  const morePagesFromWeb = async () => {
    if (only || dryRun || rechecks >= 3) return [];
    rechecks++;
    let fresh;
    try {
      fresh = await api.listPages();
    } catch {
      return [];
    }
    const have = new Set(pages.map((p) => Number(p.id)));
    let add = (fresh ?? []).filter((p) => !have.has(Number(p.id)));
    if (mode === 'morning' || mode === 'catchup') add = add.filter((p) => !p.noReels);
    // Page dồn sang mà web đã có số liệu chốt đủ -> không quét.
    return add.filter((p) => pageDates(p).length);
  };
  /** Tab nào đang quét Page nào / đang nghỉ / đang bị giữ lại vì điều tốc. */
  const slotState = new Map();
  const emit = (slots) => {
    try {
      const list = slots.map((sl) => ({ id: sl.id, ...(slotState.get(sl.id) ?? { idle: 'waiting' }) }));
      onScanState({
        tabs: slots.length,
        max: throttle?.max ?? slots.length,
        limit: throttle?.limit ?? slots.length,
        active: list.filter((x) => x.page).length,
        factor: throttle?.factor ?? 1,
        pausedUntil: pauseUntil > Date.now() ? new Date(pauseUntil).toISOString() : null,
        done: finished,
        total: pages.length,
        recycleEvery: config.tabRecyclePages,
        slots: list,
      });
    } catch {
      // trạng thái chỉ để hiển thị
    }
  };
  try {
    while (queue.length) {
      const ctx = browser.ctx ?? browser.page?.context?.();
      const slots = [{ page: browser.page, n: 0, needFresh: false, id: 1 }];
      for (let k = 1; k < wantTabs && ctx?.newPage; k++) {
        const tab = await ctx.newPage().catch(() => null);
        if (tab) slots.push({ page: tab, n: 0, needFresh: false, id: k + 1 });
      }
      const parallel = slots.length > 1;
      // Chỉ xếp lại thứ tự / điều tốc theo số tab THẬT mở được (1 tab = lần lượt như bản cũ).
      if (!throttle) {
        throttle = createThrottle(slots.length);
        if (parallel) queue = orderLongestFirst(queue, durations);
      }
      if (parallel && reopens === 0) baseLog(`Quét song song ${slots.length} tab (mỗi tab nghỉ ${config.pageDelaySeconds} giây giữa 2 Page; tự giảm số tab khi Facebook chặn tạm).`);
      sessionError = null;
      let fatal = null;
      const halt = () => !!(sessionError || throttledOut || fatal);
      // Lỗi BẤT NGỜ ở 1 tab -> dừng mọi tab rồi mới ném lỗi (trước đây Promise.all dừng ngay, tab khác đang chờ điều tốc lặp mãi
      // -> tiến trình không thoát: CI windows treo 30 phút).
      const worker = (slot) =>
        workerBody(slot)
          .catch((e) => {
            fatal ??= e;
          })
          .finally(() => {
            slot.done = true;
          });
      // v1.2.0: tab bị điều tốc giữ lại chỉ chờ khi còn tab ĐƯỢC PHÉP chạy đang làm việc. Tab 1 hết việc thoát rồi Page cuối ở tab 2
      // bị chặn tạm (trả lại hàng đợi, giảm còn 1 tab) -> trước đây tab 2 đứng chờ tab 1 đã thoát -> TREO cả lượt.
      const held = (slot) => slot.id > throttle.limit && slots.some((o) => o.id <= throttle.limit && !o.done);
      const workerBody = async (slot) => {
        // Tab sau bắt đầu lệch nhau một chút (không mở cùng lúc nhiều Page).
        if (slot.id > 1) await deps.pageDelay(Math.min(config.pageDelaySeconds * 1000, 8000) * (slot.id - 1) / slots.length, shouldStop);
        while (queue.length && !halt()) {
          if (shouldStop()) {
            stoppedAt ??= started;
            return;
          }
          // Điều tốc: tab vượt số tab đang cho phép thì đứng chờ; cả lượt đang nghỉ sau khi bị chặn tạm thì chờ hết giờ nghỉ.
          if (held(slot) || Date.now() < pauseUntil) {
            if (slotState.get(slot.id)?.idle !== 'held') {
              slotState.set(slot.id, { idle: 'held' });
              emit(slots);
            }
            await tick();
            continue;
          }
          const delayMs = Math.max(0, config.pageDelaySeconds) * 1000 * throttle.factor; // đọc mỗi lần: đổi ở giao diện là áp dụng ngay
          if (slot.n > 0 && delayMs) {
            const sec = Math.round(delayMs / 1000);
            onProgress(`Nghỉ ${sec} giây trước Page kế tiếp (${started + 1}/${pages.length})`);
            slotState.set(slot.id, { idle: 'resting', until: new Date(Date.now() + delayMs).toISOString() });
            emit(slots);
            baseLog(`  (nghỉ ${sec} giây trước Page kế tiếp${parallel ? ` - tab ${slot.id}` : ''} để Facebook không nghi ngờ${throttle.factor > 1 ? ` - gấp ${throttle.factor} lần mức cài vì Facebook vừa chặn tạm` : ''})`);
            await deps.pageDelay(delayMs, shouldStop);
            if (shouldStop()) {
              stoppedAt ??= started;
              return;
            }
            if (halt() || !queue.length) return;
            if (held(slot) || Date.now() < pauseUntil) continue;
          }
          const item = queue.shift();
          started++;
          // v1.1.5: tab Facebook dùng lâu ngốn RAM, mở trang chậm dần -> định kỳ / sau Page lỗi mạng thì mở tab mới.
          if (slot.needFresh || (config.tabRecyclePages > 0 && slot.n > 0 && slot.n % config.tabRecyclePages === 0)) {
            if (await recycleTab(slot, ctx)) baseLog(slot.needFresh ? '  (mở tab trình duyệt mới sau lỗi tải trang ở Page trước)' : '  (mở tab trình duyệt mới cho nhẹ)');
            slot.needFresh = false;
          }
          slot.n++;
          slot.pressure = false;
          slotState.set(slot.id, { page: String(item.p.name).slice(0, 120), index: item.i + 1, since: new Date().toISOString(), pagesOnTab: slot.n });
          emit(slots);
          const buf = [];
          const plog = parallel ? (m) => buf.push(m) : baseLog;
          if (parallel) baseLog(`[tab ${slot.id}] Bắt đầu "${item.p.name}" (${item.i + 1}/${pages.length})`);
          const t0 = Date.now();
          const failedBefore = failed.length;
          try {
            await withHangGuard(scanOne(item.p, item.i, slot, plog), deps.pageHangMs ?? pageHangLimitMs(), item.p.name);
            // v1.1.8: nhiều Page LIỀN lỗi (vd trình duyệt hỏng kiểu lạ) -> mở lại trình duyệt 1 lần thay vì đốt hết danh sách Page.
            failStreak = failed.length > failedBefore ? failStreak + 1 : 0;
            if (failStreak >= FAIL_STREAK_REOPEN && !sessionError) {
              plog(`  ! ${failStreak} Page liền lỗi -> mở lại trình duyệt rồi quét tiếp`);
              failStreak = 0;
              sessionError = new BrowserClosedError(`${FAIL_STREAK_REOPEN} Page liền lỗi`);
            }
            if (!dryRun) pageDurationStore.set(item.p.id, Date.now() - t0);
            const change = slot.pressure ? throttle.backoff('mở trang quá hạn nhiều lần') : throttle.ok();
            if (change && throttle.max > 1)
              plog(change.reason
                ? `  ~ ${change.reason} -> giảm còn ${change.after} tab, nghỉ gấp ${change.factor} lần mức cài`
                : `  ~ Chạy ổn định -> tăng lên ${change.after} tab, nghỉ ${change.factor > 1 ? `gấp ${change.factor} lần` : 'đúng'} mức cài`);
          } catch (e) {
            if (!(e instanceof NotLoggedInError)) throw e;
            queue.unshift(item); // quét lại sau (đổi phiên / hết giờ nghỉ) - KHÔNG gửi số liệu đọc dở
            started--;
            if (e instanceof ThrottledError || e.kind === 'throttled') {
              const ch = throttle.backoff('Facebook chặn tạm vì quá nhanh');
              if (throttle.events > MAX_THROTTLE_EVENTS) {
                throttledOut ??= e;
                plog(`  ! Facebook chặn tạm lần thứ ${throttle.events} trong lượt này -> DỪNG lượt quét (Page đã gửi được giữ nguyên). Thử lại sau 1-2 giờ hoặc giảm số tab / tăng thời gian nghỉ.`);
              } else {
                const wait = cooldownMs * throttle.events;
                pauseUntil = Math.max(pauseUntil, Date.now() + wait);
                plog(`  ! ${String(e.message).split('\n')[0]} -> giảm còn ${ch.after} tab, CẢ LƯỢT nghỉ ${Math.round(wait / 60000)} phút rồi quét lại "${item.p.name}"`);
                onProgress(`Facebook chặn tạm - nghỉ ${Math.round(wait / 60000)} phút`);
              }
            } else if (e.kind === 'browser_closed') {
              const crashes = (pageCrashes.get(item.p.id) ?? 0) + 1;
              pageCrashes.set(item.p.id, crashes);
              if (e.hang || crashes >= PAGE_CRASH_LIMIT) {
                // Page này làm trình duyệt sập / treo nhiều lần -> bỏ khỏi lượt, quét bù riêng sau (không chặn cả lượt).
                queue = queue.filter((q) => q !== item);
                deferPage(item.p, e.hang ? 'trình duyệt treo khi quét' : `trình duyệt sập ${crashes} lần khi quét`);
                plog(`  ! ${String(e.message).split('\n')[0]} -> TẠM BỎ QUA "${item.p.name}" (${e.hang ? 'treo quá giờ' : `sập ${crashes} lần`}), bot tự quét bù riêng Page này sau`);
              } else {
                plog(`  ! ${String(e.message).split('\n')[0]} -> mở lại trình duyệt rồi quét lại "${item.p.name}"`);
              }
              sessionError ??= e;
            } else {
              plog(`  ! ${String(e.message).split('\n')[0]} -> kiểm tra / đổi phiên rồi quét lại Page này`);
              sessionError ??= e;
            }
          } finally {
            for (const m of buf) baseLog(m);
            finished = report.pages.length;
            slotState.set(slot.id, { idle: 'waiting' });
            emit(slots);
          }
        }
        slotState.set(slot.id, { idle: 'done' });
        emit(slots);
      };
      emit(slots);
      await Promise.all(slots.map(worker));
      if (fatal) {
        for (const sl of slots.slice(1)) await sl.page?.close?.().catch(() => {});
        throw fatal;
      }
      for (const sl of slots.slice(1)) await sl.page?.close?.().catch(() => {});
      // v1.1.9 nhiều VPS: hết hàng đợi -> HỎI LẠI WEB phần Page của máy này. Máy khác vừa tắt / mất liên lạc thì web đã dồn Page
      // của máy đó sang máy này -> quét nốt trong cùng lượt (không Page nào bị bỏ sót).
      if (stoppedAt == null && !throttledOut && !queue.length && !sessionError) {
        const more = await morePagesFromWeb();
        if (more.length) {
          baseLog(`Web dồn thêm ${more.length} Page cho máy này (máy khác vừa tắt / mất liên lạc) -> quét tiếp: ${more.map((p) => p.name).join(', ')}.`);
          for (const p of more) {
            queue.push({ p, i: pages.length });
            pages.push(p);
          }
          continue;
        }
      }
      if (stoppedAt != null || !queue.length || throttledOut) break;
      if (sessionError) {
        if (sessionError.kind === 'browser_closed') {
          // v1.2.3: trình duyệt sập / treo -> không ném lỗi cả lượt. Quá MAX_CRASH_REOPENS lần -> dừng gọn, Page còn lại quét bù sau.
          if (++crashReopens > MAX_CRASH_REOPENS) {
            baseLog(`Trình duyệt sập ${crashReopens - 1} lần trong lượt này -> DỪNG lượt cho máy nghỉ; ${queue.length} Page chưa quét chuyển sang quét bù sau (Page đã gửi giữ nguyên).`);
            for (const q of queue) deferPage(q.p, 'chưa quét (trình duyệt sập nhiều lần trong lượt)');
            queue = [];
            break;
          }
          if (wantTabs > 1) {
            wantTabs--;
            baseLog(`Trình duyệt sập khi chạy ${wantTabs + 1} tab -> giảm còn ${wantTabs} tab cho phần còn lại của lượt (máy ${ramGb()} GB RAM).`);
          }
          baseLog(`Mở lại trình duyệt (lần ${crashReopens}), còn ${queue.length} Page chưa quét...`);
          if (!queue.length) break;
        } else if (++reopens > 3) {
          // Phiên hỏng: đổi phiên dự phòng / mở lại (tối đa 3 lần / lượt). Không còn phiên dùng được -> openVerifiedBrowser ném lỗi.
          throw sessionError;
        }
        await reopen();
      }
    }
  } catch (e) {
    if (e instanceof NotLoggedInError) {
      const cur = queue[0]?.p;
      if (cur && !report.pages.some((x) => x.fanpageId === cur.id && !x.ok)) report.pages.push({ fanpageId: cur.id, name: String(cur.name).slice(0, 200), ok: false, error: String(e.message).split('\n')[0].slice(0, 500), durationMs: 0 });
    }
    throw e;
  } finally {
    onScanState(null);
    if (browser) await closeBrowserSafely(browser);
  }
  // Chi tiết lượt quét theo đúng thứ tự Page trên web (chạy song song thì Page xong không theo thứ tự).
  const order = new Map(pages.map((p, i) => [p.id, i]));
  report.pages.sort((x, y) => (order.get(x.fanpageId) ?? 0) - (order.get(y.fanpageId) ?? 0));
  if (throttledOut) {
    const message = `Facebook chặn tạm ${throttle?.events} lần (thao tác quá nhanh) - dừng sau ${started}/${pages.length} Page, Page đã gửi được giữ nguyên. Lượt sau quét tiếp các ngày còn thiếu.`;
    log(message);
    return { status: 'failed', message, dates: allDates, pagesOk: Math.max(0, started - failed.length - skipped.length - noReelPages.length), pagesFailed: failed, pages: report.pages, ...(deferred.length ? { deferred } : {}) };
  }

  if (stoppedAt != null) {
    const message = `${STOPPED_MSG} sau ${stoppedAt}/${pages.length} Page${sent.size ? ` - đã gửi ${[...sent].join(', ')} cho các Page đã quét` : ''}.`;
    log(message);
    return { status: 'failed', stopped: true, message, dates: allDates, pagesOk: Math.max(0, stoppedAt - failed.length - skipped.length - noReelPages.length), pagesFailed: failed, pages: report.pages, ...(deferred.length ? { deferred } : {}) };
  }
  // Chỉ chế độ catchup / lượt sáng mới dời mốc "đã gửi tới ngày" (quét lại 1 ngày lẻ không làm mất ngày ở giữa); Page lỗi -> chưa dời.
  if ((mode === 'catchup' || mode === 'morning' || mode === 'evening') && !dryRun && !failed.length) {
    // Ngày TẠM TÍNH không bao giờ là mốc đã chốt (kể cả khi server trả nhầm isFinal).
    const lastFinal = [...allDates].reverse().find((d) => d !== provisional && ((sent.has(d) && finalByDate[d]) || doneOnWeb(d)));
    if (lastFinal) writeState({ lastSentFinal: lastFinal, lastRunAt: new Date().toISOString() });
  }
  const pagesOk = pages.length - failed.length - skipped.length - noReelPages.length;
  if (failed.length) log(`Có Page quét lỗi (${failed.join(', ')}). Lần chạy sau sẽ quét lại các ngày này.`);
  if (deferred.length) log(`Tạm bỏ qua ${deferred.length} Page vì trình duyệt sập / treo: ${deferred.map((d) => d.name).join(', ')} -> bot tự quét bù riêng từng Page (1 tab) sau ít phút.`);
  const skippedText =
    (skipped.length ? `, bỏ qua (không thấy video, giữ số cũ): ${skipped.join(', ')}` : '') +
    (noReelPages.length ? `, Page mới chưa có reel: ${noReelPages.join(', ')}` : '');
  const fixedUrls = report.pages.filter((x) => x.urlFixed).length;
  const fixedText = (fixedUrls ? `, sửa ${fixedUrls} link chia sẻ` : '') + (alreadyDone.length ? `, bỏ qua ${alreadyDone.length} Page đã đủ số liệu chốt` : '');
  const failedOnly = failed.filter((n) => !deferred.some((d) => d.name === n));
  const deferredText = deferred.length ? `; tạm bỏ qua ${deferred.length} Page vì trình duyệt sập (bot tự quét bù sau): ${deferred.map((d) => d.name).join(', ')}` : '';
  const message = dryRun
    ? `Quét thử (không gửi) ${allDates.join(', ')}: ${pagesOk}/${pages.length} Page OK${skippedText}`
    : weekly
      ? `Tổng kết tuần ${fmtDm(allDates[0])} - ${fmtDm(allDates[allDates.length - 1])}: ${pagesOk}/${pages.length} Page OK; ${describeUpdates(updateTotals)}${failedOnly.length ? `; lỗi: ${failedOnly.join(', ')}` : ''}${skippedText}${fixedText}${deferredText}`
      : `Đã gửi ${[...sent].join(', ') || '(không có)'}: ${pagesOk}/${pages.length} Page OK, ${postsCreated} bài đăng mới${failedOnly.length ? `, lỗi: ${failedOnly.join(', ')}` : ''}${skippedText}${fixedText}${deferredText}`;
  log('Xong.');
  return {
    status: (failed.length || skipped.length) && pagesOk === 0 ? 'failed' : 'success',
    message,
    dates: allDates,
    pagesOk,
    pagesFailed: failed,
    pages: report.pages,
    ...(alreadyDone.length ? { alreadyDone: alreadyDone.length } : {}),
    ...(weekly ? { updates: updateTotals } : {}),
    ...(deferred.length ? { deferred } : {}),
  };
}

const fmtDm = (d) => (d ? d.split('-').reverse().slice(0, 2).join('/') : '');

/** "reel: +2 mới, 5 cập nhật, 3 không đổi; bài viết: +1 mới, 0 cập nhật, 4 không đổi" */
export function describeUpdates(u) {
  const part = (label, x) => `${label}: +${x?.added ?? 0} mới, ${x?.updated ?? 0} cập nhật, ${x?.unchanged ?? 0} không đổi`;
  return `${part('reel', u?.clips)}; ${part('bài viết', u?.posts)}`;
}

/**
 * QUÉT BÙ SỐ LIỆU 1 ngày KPI (nút "Quét bù số liệu ngày dd/mm" trên web):
 *  - Web trả danh sách mục tiêu (`GET /fanpage-kpi-bot/backfill-targets?date=`): mọi clip đã có của ngày đó + bài đăng
 *    module Fanpage có ngày đăng = ngày đó và link reel/video (kể cả bài nhập tay).
 *  - Bot MỞ THẲNG từng reel (không cuộn tab -> ngày cũ vẫn quét được), đọc lại lượt xem + cảm xúc + bình luận + chia sẻ.
 *  - Reel đăng trong khung giờ của ngày -> gửi `ingest` chế độ `merge` (chỉ cập nhật / thêm clip này, KHÔNG xoá clip khác,
 *    không đụng follower). Bài ngoài khung giờ -> chỉ cập nhật số liệu bài đăng (`post-metrics`).
 *  - Đọc không được 1 reel thì giữ nguyên số cũ của reel đó (không ghi 0).
 */
export async function runBackfill({ api, date, runId, dryRun = false, log = console.log, onProgress = () => {}, report = { pages: [] }, deps: depsIn = {}, onSession = () => {}, shouldStop = () => false }) {
  const deps = { ...DEFAULT_DEPS, ...depsIn };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) throw new Error(`Ngày không hợp lệ: ${date}`);
  const h = config.startHour;
  if (date > kpiDateOf(new Date(), h)) throw new Error(`Ngày KPI ${date} chưa bắt đầu.`);
  const { start, end } = kpiWindow(date, h);
  const targets = await api.backfillTargets(date);
  const pages = (targets.pages || []).filter((p) => p.items?.length);
  const total = pages.reduce((a, p) => a + p.items.length, 0);
  log(`Quét bù số liệu ngày ${date}: ${total} reel / bài đăng ở ${pages.length} Page (${targets.missing ?? '?'} mục đang thiếu số liệu).`);
  if (!total) {
    const msg = `Ngày ${date} không có clip / bài đăng có link reel nào để quét bù.`;
    log(msg);
    return { status: 'success', message: msg, dates: [date], pagesOk: 0, pagesFailed: [], pages: [] };
  }
  const failed = [];
  let updated = 0;
  let unreadable = 0;
  let done = 0;
  const browser = await openVerifiedBrowser({ deps, log, onSession });
  const { page, close } = browser;
  const delayMs = Math.max(0, config.pageDelaySeconds) * 1000;
  let stoppedAt = null;
  try {
    for (const [pi, p] of pages.entries()) {
      if (pi > 0 && delayMs) {
        log(`  (nghỉ ${config.pageDelaySeconds} giây trước Page kế tiếp)`);
        await deps.pageDelay(delayMs, shouldStop);
      }
      if (shouldStop()) {
        stoppedAt = pi;
        break;
      }
      const t0 = Date.now();
      log(`Quét bù "${p.name}" (${p.items.length} mục)...`);
      const clips = [];
      const postMetrics = [];
      let errors = 0;
      for (const it of p.items) {
        done++;
        onProgress(`Quét bù "${p.name}" (${done}/${total})`);
        await (deps.pause ?? (() => sleep(1500 + Math.random() * 2000)))();
        let m;
        try {
          m = await deps.readVideo(page, it.externalId);
        } catch (e) {
          if (e instanceof NotLoggedInError) throw e;
          errors++;
          log(`  ! Không mở được reel ${it.externalId}: ${String(e.message).split('\n')[0]}`);
          continue;
        }
        if (!m.loaded) {
          unreadable++;
          log(`  ! Reel ${it.externalId}: không đọc được số liệu (reel bị xoá / ẩn?), giữ số cũ`);
          continue;
        }
        const publishedAt = m.publishTime ? new Date(m.publishTime * 1000).toISOString() : it.publishedAt ?? null;
        const views = m.views ?? parseCount(m.viewsText) ?? null;
        const metrics = {
          views: views ?? it.views ?? 0,
          likes: m.likes ?? it.likes ?? 0,
          comments: m.comments ?? it.comments ?? 0,
          ...(m.shares != null ? { shares: m.shares } : {}),
        };
        log(
          `  - ${it.externalId}: ${views != null ? `${views.toLocaleString('vi-VN')} view` : 'view giữ số cũ'}, ${metrics.likes} cảm xúc, ${metrics.comments} bình luận, ${m.shares ?? '?'} chia sẻ`,
        );
        const at = publishedAt ? new Date(publishedAt) : null;
        if (at && at >= start && at < end) {
          clips.push({
            externalId: it.externalId,
            url: it.url || `https://www.facebook.com/reel/${it.externalId}/`,
            ...(it.title || m.title ? { title: String(it.title || m.title).slice(0, 500) } : {}),
            publishedAt: at.toISOString(),
            ...(m.viewsText || it.viewsText ? { viewsText: String(m.viewsText || it.viewsText).replace(/\s*(lượt xem|views?)\s*$/i, '').slice(0, 20) } : {}),
            ...metrics,
          });
        } else if (it.postId) {
          postMetrics.push({ postId: it.postId, ...(views != null ? { views } : {}), likes: metrics.likes, comments: metrics.comments, ...(m.shares != null ? { shares: m.shares } : {}) });
        }
      }
      const pageReport = { fanpageId: p.fanpageId, name: String(p.name).slice(0, 200), ok: true, clipsFound: clips.length, durationMs: 0, perDate: [{ date, clips: clips.length, views: clips.reduce((a, c) => a + c.views, 0) }], diag: `quét bù: ${clips.length} clip trong khung giờ, ${postMetrics.length} bài ngoài khung giờ${errors ? `, ${errors} lỗi mở reel` : ''}`.slice(0, 500) };
      report.pages.push(pageReport);
      try {
        if (dryRun) {
          log(`  [dry-run] clips=${JSON.stringify(clips)} posts=${JSON.stringify(postMetrics)}`);
        } else {
          if (clips.length) {
            const r = await api.ingest({ date, mode: 'merge', pages: [{ fanpageId: p.fanpageId, clips }], ...(runId ? { runId } : {}) });
            const sync = r.pages?.[0]?.sync;
            log(`  => Đã cập nhật ${clips.length} clip ngày ${date}${sync ? ` (bài đăng: +${sync.postsCreated} mới, ${sync.postsUpdated} cập nhật${sync.postsFilled ? `, bổ sung số cho ${sync.postsFilled} bài nhập tay` : ''})` : ''}`);
          }
          if (postMetrics.length) {
            const r = await api.postMetrics({ fanpageId: p.fanpageId, items: postMetrics });
            log(`  => Cập nhật số liệu ${r.updated ?? 0}/${postMetrics.length} bài đăng ngoài khung giờ`);
          }
        }
        updated += clips.length + postMetrics.length;
        if (errors && !clips.length && !postMetrics.length) {
          Object.assign(pageReport, { ok: false, error: 'Không mở được reel nào' });
          failed.push(p.name);
        }
      } catch (e) {
        const error = `Gửi số liệu quét bù lỗi: ${String(e.message).split('\n')[0]}`;
        Object.assign(pageReport, { ok: false, error: error.slice(0, 500) });
        failed.push(p.name);
        log(`  ! ${error}`);
      }
      pageReport.durationMs = Date.now() - t0;
    }
  } finally {
    await close();
  }
  if (stoppedAt != null) {
    const message = `${STOPPED_MSG} sau ${stoppedAt}/${pages.length} Page (quét bù ngày ${date}, đã cập nhật ${updated} mục).`;
    log(message);
    return { status: 'failed', stopped: true, message, dates: [date], pagesOk: Math.max(0, stoppedAt - failed.length), pagesFailed: failed, pages: report.pages };
  }
  const pagesOk = pages.length - failed.length;
  const message = `${dryRun ? 'Quét thử (không gửi) bù' : 'Quét bù'} số liệu ngày ${date}: cập nhật ${updated}/${total} reel${unreadable ? `, ${unreadable} reel không đọc được` : ''}${failed.length ? `, lỗi: ${failed.join(', ')}` : ''}`;
  log(message);
  return { status: failed.length && pagesOk === 0 ? 'failed' : 'success', message, dates: [date], pagesOk, pagesFailed: failed, pages: report.pages };
}
