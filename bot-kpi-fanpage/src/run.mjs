// 1 lượt quét: lấy danh sách Page từ web -> mở Facebook bằng trình duyệt của bot -> chia clip theo ngày KPI -> gửi lên web.
// Dùng chung cho `npm start/now/dry-run` (index.mjs) và agent (agent.mjs, khi Admin bấm "Quét ngay" hoặc tới lịch).
import { openBrowser } from './browser.mjs';
import { config, readState, writeState } from './common.mjs';
import { readVerifiedInfo, sendVerified } from './verify-flag.mjs';
import { checkFacebookSession, describeDiag, NotLoggedInError, readPageInfo, readVideo, scanPage } from './facebook.mjs';
import * as fbSessions from './fb-sessions.mjs';
import { addDays, finalDatesToSend, kpiDateOf, kpiWindow, parseCount } from './kpi-time.mjs';
import { pageUrlForScan } from './share-link.mjs';
import { namesMatch } from './nav.mjs';
import { weekDatesOf } from './schedule.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const STATUS_TEXT = { ok: 'bình thường', logged_out: 'bị đăng xuất', checkpoint: 'bị Facebook bắt xác minh', error: 'không kiểm tra được', missing: 'chưa đăng nhập' };
export const sessionStatusText = (st) => STATUS_TEXT[st] ?? st;

/** Số ngày từ `date` tới ngày KPI hiện tại (để cuộn sâu hơn khi quét lại ngày cũ). */
export function daysBack(date, now = new Date(), h = config.startHour) {
  const cur = kpiDateOf(now, h);
  let n = 0;
  for (let d = date; d < cur && n < 400; d = addDays(d, 1)) n++;
  return n;
}

/** Mở tab mới trong cùng trình duyệt (giữ phiên đăng nhập), đóng tab cũ. Trả true nếu đã đổi. Lỗi -> giữ tab cũ. */
export async function recycleTab(browser) {
  const ctx = browser?.ctx ?? browser?.page?.context?.();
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
export const VIDEO_TAB_USELESS_AFTER = 3;
export const VIDEO_TAB_RECHECK_EVERY = 6;
/** Các chế độ được phép bỏ tab Video (lượt hằng ngày). Tổng kết tuần / quét lại ngày / quét 1 Page / bù Page mới luôn quét đủ. */
const VIDEO_SKIP_MODES = new Set(['morning', 'catchup', 'today']);

export const videoTabStore = {
  get: (id) => readState().videoTab?.[id] ?? null,
  set: (id, v) => writeState({ videoTab: { ...(readState().videoTab ?? {}), [id]: v } }),
};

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

/** Nghỉ giữa 2 Page: dao động ±30% quanh số giây cấu hình (đều đặn tuyệt đối dễ bị nhận ra là bot). */
export const jitterDelay = (ms, rnd = Math.random) => (ms > 0 ? Math.round(ms * (0.7 + rnd() * 0.6)) : 0);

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
    // Lượt SÁNG (v1.0.6): luôn chốt lại ngày KPI hôm qua (kể cả đã gửi) + các ngày đã chốt còn thiếu; không gửi tạm tính.
    const yesterday = addDays(current, -1);
    return { finals: [...new Set([...finals, yesterday])].sort(), provisional: null };
  }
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
  runId,
  dryRun = false,
  log = console.log,
  onProgress = () => {},
  report = { pages: [] },
  /** Kết quả kiểm tra phiên Facebook (trước khi quét / khi nghi phiên hỏng) -> agent báo web. */
  onSession = () => {},
  /** true = người dùng bấm "Dừng quét": dừng trước Page kế tiếp (Page đang quét dở vẫn quét xong, đã gửi thì giữ). */
  shouldStop = () => false,
  // Cho test thay trình duyệt / hàm quét Facebook bằng bản giả.
  deps: depsIn = {},
}) {
  const deps = { ...DEFAULT_DEPS, ...depsIn };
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
  if (!pages.length) {
    const msg = only ? 'Các Page cần quét không còn trong danh sách Page trên web (đã lưu trữ / xoá).' : 'Module Fanpage chưa có Page Facebook nào (chưa lưu trữ) để quét.';
    log(msg);
    return { status: 'success', message: msg, dates: allDates, pagesOk: 0, pagesFailed: [] };
  }

  const h = config.startHour;
  const from = kpiWindow(allDates[0], h).start;
  const lastEnd = kpiWindow(allDates[allDates.length - 1], h).end;
  const to = lastEnd > now ? now : lastEnd;
  const failed = [];
  /** Page không liệt kê được video nào dù phiên Facebook bình thường -> KHÔNG gửi (giữ số cũ), không chặn mốc catchup. */
  const skipped = [];
  /** Page mới chưa có số liệu và chưa có reel / video nào -> đánh dấu "chưa có reel" (không phải lỗi), web bỏ qua kéo bù. */
  const noReelPages = [];
  const sent = new Set();
  const delayMs = Math.max(0, config.pageDelaySeconds) * 1000;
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
  async function sendPage(p, entries, { merge = false, pageReport = null } = {}) {
    for (const { date: d, entry } of entries) {
      // merge (v1.1.1): quét bài viết lỗi -> KHÔNG ghi đè cả ngày (replace sẽ xoá các bài viết đã có), chỉ cập nhật / thêm clip gửi lên.
      const payload = { date: d, pages: [entry], ...(merge ? { mode: 'merge' } : {}), ...(runId ? { runId } : {}) };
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
  async function sendFollowers(p, followers) {
    if (dryRun) return log(`  [dry-run] "${p.name}": follower ${followers}`);
    try {
      const r = await api.sendFollowers({ fanpageId: p.id, followers });
      log(`  => Follower ${followers}: ${r?.followers === 'held' ? 'thay đổi bất thường, web chờ lần quét sau xác nhận' : 'đã gửi'}`);
    } catch (e) {
      log(`  ! Không gửi được follower của "${p.name}": ${String(e.message).split('\n')[0]}`);
    }
  }

  let browser = await openVerifiedBrowser({ deps, log, onSession });
  /** Phiên hỏng giữa lượt -> đóng trình duyệt, đổi phiên dự phòng (nếu có) rồi mở lại. Không còn phiên -> ném lỗi. */
  const reopen = async () => {
    await browser.close().catch(() => {});
    browser = null;
    browser = await openVerifiedBrowser({ deps, log, onSession });
  };
  let stoppedAt = null;
  let needFreshTab = false;
  try {
    for (const [i, p] of pages.entries()) {
      if (shouldStop()) {
        stoppedAt = i;
        break;
      }
      if (i > 0 && delayMs) {
        const wait = jitterDelay(delayMs);
        onProgress(`Nghỉ ${Math.round(wait / 1000)} giây trước Page kế tiếp (${i + 1}/${pages.length})`);
        log(`  (nghỉ ${Math.round(wait / 1000)} giây trước Page kế tiếp để Facebook không nghi ngờ)`);
        await deps.pageDelay(wait, shouldStop);
        if (shouldStop()) {
          stoppedAt = i;
          break;
        }
      }
      // v1.1.5: tab Facebook dùng lâu (nhiều Page) ngốn RAM, mở trang chậm dần -> định kỳ / sau Page lỗi mạng thì mở tab mới.
      if (needFreshTab || (config.tabRecyclePages > 0 && i > 0 && i % config.tabRecyclePages === 0)) {
        if (await recycleTab(browser)) log(needFreshTab ? '  (mở tab trình duyệt mới sau lỗi tải trang ở Page trước)' : '  (mở tab trình duyệt mới cho nhẹ)');
        needFreshTab = false;
      }
      log(`Quét "${p.name}"...`);
      onProgress(`Đang quét "${p.name}" (${i + 1}/${pages.length})`);
      const t0 = Date.now();
      // v1.2.0: link CHIA SẺ (facebook.com/share/..., fb.me/...) không ghép được tab Reels / Video -> mở ra link Page thật,
      // quét bằng link đó và báo web sửa lại link trong module Fanpage.
      let pageUrl = p.url;
      let urlFixed = null;
      try {
        const r = await deps.pageUrl(browser.page, p, { api, log, cache: shareLinkCache, dryRun });
        pageUrl = r.url;
        urlFixed = r.fixed;
      } catch (e) {
        if (e instanceof NotLoggedInError) throw e;
        const error = `Link Page lỗi: ${String(e.message).split('\n')[0]}`;
        report.pages.push({ fanpageId: p.id, name: String(p.name).slice(0, 200), ok: false, error: error.slice(0, 500), durationMs: Date.now() - t0 });
        failed.push(p.name);
        log(`  ! ${error}`);
        continue;
      }
      let scanned;
      /** Danh sách trống nhưng phiên Facebook đã kiểm tra là TỐT -> follower đọc được là thật. */
      let sessionOk = false;
      for (let attempt = 0; ; attempt++) {
        try {
          const vHist = videoTabStore.get(p.id);
          const skipVideoTab = shouldSkipVideoTab(vHist, mode);
          scanned = await deps.scanPage(browser.page, pageUrl, from, to, { scrollRounds, log, skipVideoTab });
          if (!dryRun && scanned?.diag) videoTabStore.set(p.id, nextVideoTabHist(vHist, scanned.diag));
          // Cả 2 tab trống -> kiểm tra phiên ngay: hỏng thì coi như bị đăng xuất (đổi phiên / dừng), KHÔNG ghi 0.
          if (scanned.diag?.emptyList) {
            const chk = await deps.checkSession(browser.page);
            deps.sessions.recordCheck?.(fbSessions.ACTIVE_ID, chk);
            onSession(chk);
            if (chk.status === 'logged_out' || chk.status === 'checkpoint')
              throw new NotLoggedInError(`Phiên Facebook ${sessionStatusText(chk.status)}: ${chk.detail}`, chk.status);
            sessionOk = chk.status === 'ok';
          }
          break;
        } catch (e) {
          if (e instanceof NotLoggedInError && attempt === 0) {
            log(`  ! ${String(e.message).split('\n')[0]} -> kiểm tra / đổi phiên rồi quét lại Page này`);
            try {
              await reopen();
              continue;
            } catch (e2) {
              e = e2;
            }
          }
          const error = String(e.message).split('\n')[0];
          report.pages.push({ fanpageId: p.id, name: String(p.name).slice(0, 200), ok: false, error: error.slice(0, 500), durationMs: Date.now() - t0 });
          if (e instanceof NotLoggedInError) throw e;
          failed.push(p.name);
          log(`  ! Lỗi khi quét "${p.name}": ${error}`);
          needFreshTab = true;
          scanned = null;
          break;
        }
      }
      if (!scanned) continue;
      // Quét riêng 1 Page: đọc luôn ngày tạo Page (tuổi Page) cho web đánh giá follower đột biến. Phụ trợ, lỗi thì bỏ qua.
      let verified = null;
      if (mode === 'page' && !dryRun && verify) {
        // XÁC MINH: đọc follower 2 lần (tải lại trang) -> web ghi đè số liệu bằng số này + gỡ cờ Nghi ngờ.
        log(`  Xác minh follower \"${p.name}\" (đọc 2 lần)...`);
        const info = await readVerifiedInfo(deps.readPageInfo, browser.page, pageUrl, { log }).catch((e) => {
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
        const info = await deps.readPageInfo(browser.page, pageUrl).catch(() => null);
        if (info?.createdDate) {
          log(`  Page tạo ngày ${info.createdDate}.`);
          await api.sendFollowers({ fanpageId: p.id, pageCreatedDate: info.createdDate }).catch((e) => log(`  ! Không gửi được ngày tạo Page: ${String(e.message).split('\n')[0]}`));
        }
      }
      const { clips, diag } = scanned;
      if ((diag?.nav?.timeouts ?? 0) >= 2) needFreshTab = true;
      // v1.1.5: tên Page trên Facebook khác hẳn tên trong Workbase -> link Page có thể trỏ nhầm sang Page khác.
      const nameMismatch = diag?.fbName && !namesMatch(p.name, diag.fbName) ? diag.fbName : null;
      if (nameMismatch) log(`  ! Tên Page trên Facebook là "${nameMismatch}", khác tên "${p.name}" trong Workbase -> kiểm tra lại link Page (có thể trỏ nhầm Page khác).`);
      // Đã xác minh -> dùng số đã xác minh (đọc 2 lần) cho số liệu lượt này, không dùng số đọc 1 lần lúc cuộn video.
      const followers = verified ?? scanned.followers;
      // Page không có reel: không gửi clip (tránh ghi 0), nhưng follower vẫn phải cập nhật - nếu không số cũ / sai bị giữ mãi.
      // Tổng kết tuần KHÔNG ghi đè follower (chỉ cập nhật reel / bài viết).
      if (diag?.emptyList && sessionOk && followers != null && verified == null && !weekly) await sendFollowers(p, followers);
      if (diag?.emptyList && (p.noReels || p.lastDate === null)) {
        const error = 'Page mới - chưa có reel / video nào. Đánh dấu "chưa có reel": bỏ qua kéo bù, lượt quét tối kiểm tra lại.';
        report.pages.push({ fanpageId: p.id, name: String(p.name).slice(0, 200), ok: false, noReels: true, error, durationMs: Date.now() - t0, diag: describeDiag(diag).slice(0, 500) });
        noReelPages.push(p.name);
        log(`  - "${p.name}": ${error}`);
        continue;
      }
      if (diag?.emptyList) {
        const error = 'Không thấy video nào ở tab Reels lẫn tab Video (phiên Facebook vẫn bình thường). KHÔNG gửi để giữ nguyên số liệu cũ - kiểm tra link Page / Page bị ẩn.';
        report.pages.push({ fanpageId: p.id, name: String(p.name).slice(0, 200), ok: false, skipped: true, error, durationMs: Date.now() - t0, diag: describeDiag(diag).slice(0, 500) });
        skipped.push(p.name);
        log(`  ! "${p.name}": ${error}`);
        continue;
      }
      const perDate = [];
      const entries = [];
      // Ngày reel đầu tiên của Page (web đã biết, hoặc lần quét này vừa thấy hết danh sách): ngày trước đó không có số liệu
      // -> KHÔNG gửi (khỏi ghi 0 clip / "Chưa đạt" cho những ngày Page chưa đăng gì).
      const seenFirst = scanned.firstReelAt ? kpiDateOf(scanned.firstReelAt, h) : null;
      const firstReelDate = [p.firstReelDate, seenFirst].filter(Boolean).sort()[0] ?? null;
      const beforeFirst = firstReelDate ? allDates.filter((d) => d < firstReelDate) : [];
      if (beforeFirst.length) log(`  (Page đăng reel đầu tiên ngày ${firstReelDate}: bỏ ${beforeFirst.length} ngày trước đó - không có số liệu)`);
      for (const d of allDates) {
        if (firstReelDate && d < firstReelDate) continue;
        const { start, end } = kpiWindow(d, h);
        const dayClips = clips.filter((c) => new Date(c.publishedAt) >= start && new Date(c.publishedAt) < end);
        // Follower chỉ đọc được số HIỆN TẠI -> chỉ gắn cho ngày mới nhất trong lần chạy.
        const isLatest = d === allDates[allDates.length - 1];
        entries.push({ date: d, entry: { fanpageId: p.id, ...(isLatest && followers != null && !weekly ? { followers } : {}), clips: dayClips } });
        perDate.push({ date: d, clips: dayClips.length, views: dayClips.reduce((a, c) => a + (c.views || 0), 0) });
      }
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
      if (partial && !weekly) log(`  (đọc chưa đủ mọi phần của Page -> gửi chế độ cập nhật, giữ nguyên số liệu cũ không đọc tới)`);
      try {
        // Tổng kết tuần: luôn gửi chế độ CẬP NHẬT (merge) - không xoá reel / bài viết đã có, chỉ cập nhật / thêm mục đọc được.
        await sendPage(p, entries, { merge: weekly || partial, pageReport });
        if (partial && !weekly && followers != null && verified == null && entries.length) await sendFollowers(p, followers);
      } catch (e) {
        const error = `Quét xong nhưng gửi số liệu lỗi: ${String(e.message).split('\n')[0]}`;
        Object.assign(pageReport, { ok: false, error: error.slice(0, 500) });
        failed.push(p.name);
        log(`  ! ${error}`);
      }
    }
  } finally {
    if (browser) await browser.close();
  }

  if (stoppedAt != null) {
    const message = `${STOPPED_MSG} sau ${stoppedAt}/${pages.length} Page${sent.size ? ` - đã gửi ${[...sent].join(', ')} cho các Page đã quét` : ''}.`;
    log(message);
    return { status: 'failed', stopped: true, message, dates: allDates, pagesOk: Math.max(0, stoppedAt - failed.length - skipped.length - noReelPages.length), pagesFailed: failed, pages: report.pages };
  }
  // Chỉ chế độ catchup / lượt sáng mới dời mốc "đã gửi tới ngày" (quét lại 1 ngày lẻ không làm mất ngày ở giữa); Page lỗi -> chưa dời.
  if ((mode === 'catchup' || mode === 'morning') && !dryRun && !failed.length) {
    const lastFinal = [...allDates].reverse().find((d) => sent.has(d) && finalByDate[d]);
    if (lastFinal) writeState({ lastSentFinal: lastFinal, lastRunAt: new Date().toISOString() });
  }
  const pagesOk = pages.length - failed.length - skipped.length - noReelPages.length;
  if (failed.length) log(`Có Page quét lỗi (${failed.join(', ')}). Lần chạy sau sẽ quét lại các ngày này.`);
  const skippedText =
    (skipped.length ? `, bỏ qua (không thấy video, giữ số cũ): ${skipped.join(', ')}` : '') +
    (noReelPages.length ? `, Page mới chưa có reel: ${noReelPages.join(', ')}` : '');
  const fixedUrls = report.pages.filter((x) => x.urlFixed).length;
  const fixedText = fixedUrls ? `, sửa ${fixedUrls} link chia sẻ` : '';
  const message = dryRun
    ? `Quét thử (không gửi) ${allDates.join(', ')}: ${pagesOk}/${pages.length} Page OK${skippedText}`
    : weekly
      ? `Tổng kết tuần ${fmtDm(allDates[0])} - ${fmtDm(allDates[allDates.length - 1])}: ${pagesOk}/${pages.length} Page OK; ${describeUpdates(updateTotals)}${failed.length ? `; lỗi: ${failed.join(', ')}` : ''}${skippedText}${fixedText}`
      : `Đã gửi ${[...sent].join(', ') || '(không có)'}: ${pagesOk}/${pages.length} Page OK, ${postsCreated} bài đăng mới${failed.length ? `, lỗi: ${failed.join(', ')}` : ''}${skippedText}${fixedText}`;
  log('Xong.');
  return {
    status: (failed.length || skipped.length) && pagesOk === 0 ? 'failed' : 'success',
    message,
    dates: allDates,
    pagesOk,
    pagesFailed: failed,
    pages: report.pages,
    ...(weekly ? { updates: updateTotals } : {}),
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
