// 1 lượt quét: lấy danh sách Page từ web -> mở Facebook bằng trình duyệt của bot -> chia clip theo ngày KPI -> gửi lên web.
// Dùng chung cho `npm start/now/dry-run` (index.mjs) và agent (agent.mjs, khi Admin bấm "Quét ngay" hoặc tới lịch).
import { openBrowser } from './browser.mjs';
import { config, readState, writeState } from './common.mjs';
import { describeDiag, NotLoggedInError, readVideo, scanPage } from './facebook.mjs';
import { finalDatesToSend, kpiDateOf, kpiWindow, parseCount } from './kpi-time.mjs';

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * Các ngày cần quét theo chế độ:
 *  - catchup: các ngày ĐÃ CHỐT còn thiếu (từ lần gửi thành công cuối, tối đa MAX_CATCHUP_DAYS) (+ hôm nay tạm tính nếu SEND_PROVISIONAL=true)
 *  - today:   ngày KPI hiện tại (từ 9:00 hôm nay tới bây giờ, tạm tính)
 *  - date:    đúng 1 ngày KPI (chưa hết khung thì tính tới bây giờ, tạm tính)
 * Trả về { finals: [...], provisional: 'YYYY-MM-DD' | null }.
 */
export function planDates({ mode = 'catchup', date } = {}, now = new Date(), state = readState()) {
  const h = config.startHour;
  const current = kpiDateOf(now, h);
  if (mode === 'today') return { finals: [], provisional: current };
  if (mode === 'date') {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date || '')) throw new Error(`Ngày không hợp lệ: ${date}`);
    if (date > current) throw new Error(`Ngày KPI ${date} chưa bắt đầu (khung bắt đầu ${h}:00 ngày đó).`);
    return date === current ? { finals: [], provisional: date } : { finals: [date], provisional: null };
  }
  const finals = finalDatesToSend(now, state.lastSentFinal, config.maxCatchup, h);
  return { finals, provisional: config.sendProvisional ? current : null };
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
  runId,
  dryRun = false,
  log = console.log,
  onProgress = () => {},
  report = { pages: [] },
  // Cho test thay trình duyệt / hàm quét Facebook bằng bản giả.
  deps = { openBrowser, scanPage, readVideo },
}) {
  if (mode === 'backfill') return runBackfill({ api, date, runId, dryRun, log, onProgress, report, deps });
  const now = new Date();
  const { finals, provisional } = planDates({ mode, date }, now);
  const allDates = [...finals, ...(provisional ? [provisional] : [])];
  if (!allDates.length) {
    const msg = `Đã gửi đủ tới ngày ${readState().lastSentFinal}. Không có gì để quét.`;
    log(msg);
    return { status: 'success', message: msg, dates: [], pagesOk: 0, pagesFailed: [] };
  }
  log(`Ngày cần quét: ${[...finals, ...(provisional ? [provisional + ' (tạm tính)'] : [])].join(', ')}`);

  const pages = await api.listPages();
  log(`Lấy được ${pages.length} Page Facebook từ web.`);
  if (!pages.length) {
    const msg = 'Module Fanpage chưa có Page Facebook nào (chưa lưu trữ) để quét.';
    log(msg);
    return { status: 'success', message: msg, dates: allDates, pagesOk: 0, pagesFailed: [] };
  }

  const h = config.startHour;
  const from = kpiWindow(allDates[0], h).start;
  const lastEnd = kpiWindow(allDates[allDates.length - 1], h).end;
  const to = lastEnd > now ? now : lastEnd;
  const failed = [];
  const sent = new Set();
  /** Ngày nào server xác nhận "đã chốt" ở MỌI lần gửi (để dời mốc lastSentFinal của chế độ catchup). */
  const finalByDate = Object.fromEntries(allDates.map((d) => [d, true]));
  let postsCreated = 0;

  /**
   * Gửi số liệu của 1 Page NGAY sau khi quét xong Page đó (mỗi ngày KPI 1 lần gửi) -> bài đăng mới hiện ở module
   * Fanpage trong lúc bot còn quét các Page khác; lượt bị lỗi giữa chừng cũng không mất số liệu các Page đã xong.
   * Server ghi đè theo (Page, ngày) nên gửi riêng từng Page không ảnh hưởng Page khác.
   */
  async function sendPage(p, entries) {
    for (const { date: d, entry } of entries) {
      const payload = { date: d, pages: [entry], ...(runId ? { runId } : {}) };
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
      log(
        `  => Đã gửi ngày ${d} (${r.isFinal ? 'đã chốt' : 'tạm tính'}): ${pr?.clips ?? entry.clips.length} clip` +
          (sync ? `, bài đăng Fanpage: +${sync.postsCreated} mới, ${sync.postsUpdated} cập nhật${sync.postsSkipped ? `, bỏ qua ${sync.postsSkipped} bài nhập tay` : ''}` : '') +
          (pr?.skippedOutsideWindow ? `, bỏ ${pr.skippedOutsideWindow} clip ngoài khung giờ` : ''),
      );
    }
  }

  const { page, close } = await deps.openBrowser();
  try {
    for (const [i, p] of pages.entries()) {
      log(`Quét "${p.name}"...`);
      onProgress(`Đang quét "${p.name}" (${i + 1}/${pages.length})`);
      const t0 = Date.now();
      let scanned;
      try {
        scanned = await deps.scanPage(page, p.url, from, to, {
          scrollRounds: 3 + Math.min(allDates.length, 7),
          log,
        });
      } catch (e) {
        const error = String(e.message).split('\n')[0];
        report.pages.push({ fanpageId: p.id, name: String(p.name).slice(0, 200), ok: false, error: error.slice(0, 500), durationMs: Date.now() - t0 });
        if (e instanceof NotLoggedInError) throw e;
        failed.push(p.name);
        log(`  ! Lỗi khi quét "${p.name}": ${error}`);
        continue;
      }
      const { clips, followers, diag } = scanned;
      const perDate = [];
      const entries = [];
      for (const d of allDates) {
        const { start, end } = kpiWindow(d, h);
        const dayClips = clips.filter((c) => new Date(c.publishedAt) >= start && new Date(c.publishedAt) < end);
        // Follower chỉ đọc được số HIỆN TẠI -> chỉ gắn cho ngày mới nhất trong lần chạy.
        const isLatest = d === allDates[allDates.length - 1];
        entries.push({ date: d, entry: { fanpageId: p.id, ...(isLatest && followers != null ? { followers } : {}), clips: dayClips } });
        perDate.push({ date: d, clips: dayClips.length, views: dayClips.reduce((a, c) => a + (c.views || 0), 0) });
      }
      const diagText = describeDiag(diag);
      log(`  -> ${clips.length} clip trong khoảng cần quét (${perDate.map((x) => `${x.date}: ${x.clips}`).join(', ')}), follower: ${followers ?? 'không đọc được'}`);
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
        diag: diagText.slice(0, 500),
      };
      report.pages.push(pageReport);
      try {
        await sendPage(p, entries);
      } catch (e) {
        const error = `Quét xong nhưng gửi số liệu lỗi: ${String(e.message).split('\n')[0]}`;
        Object.assign(pageReport, { ok: false, error: error.slice(0, 500) });
        failed.push(p.name);
        log(`  ! ${error}`);
      }
    }
  } finally {
    await close();
  }

  // Chỉ chế độ catchup mới dời mốc "đã gửi tới ngày" (quét lại 1 ngày lẻ không làm mất ngày ở giữa); Page lỗi -> chưa dời.
  if (mode === 'catchup' && !dryRun && !failed.length) {
    const lastFinal = [...allDates].reverse().find((d) => sent.has(d) && finalByDate[d]);
    if (lastFinal) writeState({ lastSentFinal: lastFinal, lastRunAt: new Date().toISOString() });
  }
  const pagesOk = pages.length - failed.length;
  if (failed.length) log(`Có Page quét lỗi (${failed.join(', ')}). Lần chạy sau sẽ quét lại các ngày này.`);
  const message = dryRun
    ? `Quét thử (không gửi) ${allDates.join(', ')}: ${pagesOk}/${pages.length} Page OK`
    : `Đã gửi ${[...sent].join(', ') || '(không có)'}: ${pagesOk}/${pages.length} Page OK, ${postsCreated} bài đăng mới${failed.length ? `, lỗi: ${failed.join(', ')}` : ''}`;
  log('Xong.');
  return {
    status: failed.length && pagesOk === 0 ? 'failed' : 'success',
    message,
    dates: allDates,
    pagesOk,
    pagesFailed: failed,
    pages: report.pages,
  };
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
export async function runBackfill({ api, date, runId, dryRun = false, log = console.log, onProgress = () => {}, report = { pages: [] }, deps }) {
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
  const { page, close } = await deps.openBrowser();
  try {
    for (const p of pages) {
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
  const pagesOk = pages.length - failed.length;
  const message = `${dryRun ? 'Quét thử (không gửi) bù' : 'Quét bù'} số liệu ngày ${date}: cập nhật ${updated}/${total} reel${unreadable ? `, ${unreadable} reel không đọc được` : ''}${failed.length ? `, lỗi: ${failed.join(', ')}` : ''}`;
  log(message);
  return { status: failed.length && pagesOk === 0 ? 'failed' : 'success', message, dates: [date], pagesOk, pagesFailed: failed, pages: report.pages };
}
