// SOI 1 Page Facebook (CHỈ ĐỌC, không gửi gì lên web): kiểm tra cách quét NHANH lấy được gì từ dữ liệu trang.
//   npm run inspect-page -- "<link Page>"               soi tab Reels + Video trong 7 ngày gần nhất
//   npm run inspect-page -- "<link Page>" --days 3      khoảng ngày khác
//   npm run inspect-page -- "<link Page>" --verify      mở thêm 3 reel đầu bằng cách cũ để ĐỐI CHIẾU số liệu
//   npm run inspect-page -- "<link Page>" --pick        mở trình duyệt, BẤM vào phần tử trên trang (vd số lượt xem)
//                                                       -> in ra selector ỔN ĐỊNH (bỏ class mã hoá) + chữ của phần tử
// Kết quả (chỉ các số liệu đã bóc, không lưu nội dung thô của Facebook) ghi vào <dữ liệu>/inspect/<thời gian>.json.
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR } from './common.mjs';
import { openBrowser } from './browser.mjs';
import { attachDataCollector, readVideo, readVideosTab, scanPage, describeDiag } from './facebook.mjs';
import { reelsTabUrl, videosTabUrl } from './kpi-time.mjs';

const args = process.argv.slice(2);
const pageUrl = args.find((a) => /^https?:\/\//.test(a));
const flag = (n) => args.includes(`--${n}`);
const days = Number(args[args.indexOf('--days') + 1]) || 7;
if (!pageUrl) {
  console.log('Cách dùng: npm run inspect-page -- "<link Page Facebook>" [--days 7] [--verify] [--pick]');
  process.exit(1);
}
const fmt = (sec) => (sec ? new Date(sec * 1000).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' }) : '—');
const pct = (n, d) => (d ? `${Math.round((n / d) * 100)}%` : '—');

/** Chế độ chọn phần tử: mỗi cú bấm bị CHẶN (không tác động trang), chỉ in thông tin phần tử. */
async function pickMode(page) {
  await page.exposeFunction('__azPicked', (info) => {
    console.log('\n--- Phần tử đã chọn ---');
    console.log(`Chữ hiển thị  : ${info.text || '(trống)'}`);
    console.log(`Selector ổn định: ${info.stable}`);
    if (info.aria) console.log(`aria-label    : ${info.aria}`);
    if (info.href) console.log(`Link gần nhất : ${info.href}`);
    console.log(`Class mã hoá  : ${info.obfuscated ? 'CÓ (không dùng làm selector)' : 'không'}`);
  });
  await page.addInitScript(() => {
    const stableSelector = (el) => {
      const parts = [];
      for (let n = el, i = 0; n && n.nodeType === 1 && i < 6; n = n.parentElement, i++) {
        let p = n.tagName.toLowerCase();
        const aria = n.getAttribute('aria-label');
        const role = n.getAttribute('role');
        const href = n.getAttribute('href');
        if (href && /\/reel\/|\/videos\//.test(href)) {
          parts.unshift(`a[href*="${href.includes('/reel/') ? '/reel/' : '/videos/'}"]`);
          break;
        }
        if (aria) p += `[aria-label="${aria.slice(0, 40).replace(/"/g, '\\"')}"]`;
        else if (role) p += `[role="${role}"]`;
        parts.unshift(p);
        if (aria) break;
      }
      return parts.join(' > ');
    };
    document.addEventListener(
      'click',
      (e) => {
        e.preventDefault();
        e.stopPropagation();
        const el = e.target;
        const cls = String(el.className || '');
        window.__azPicked({
          text: (el.innerText || '').trim().slice(0, 120),
          aria: el.getAttribute('aria-label'),
          href: el.closest('a')?.href || null,
          stable: stableSelector(el),
          obfuscated: /(^|\s)x[0-9a-z]{4,9}(\s|$)/.test(cls),
        });
        el.style.outline = '2px solid #e11d48';
      },
      true,
    );
  });
  await page.goto(reelsTabUrl(pageUrl), { waitUntil: 'domcontentloaded', timeout: 60000 });
  console.log('Chế độ chọn: bấm vào phần tử bất kỳ trên trang (bấm bị chặn, trang không bị thay đổi). Đóng cửa sổ để thoát.');
  await new Promise((r) => page.on('close', r));
}

const { page, close } = await openBrowser(flag('pick') ? { headless: false } : {});
try {
  if (flag('pick')) {
    await pickMode(page);
  } else {
    const to = new Date();
    const from = new Date(to.getTime() - days * 86_400_000);
    console.log(`Soi: ${pageUrl}\nKhoảng: ${fmt(from / 1000)} -> ${fmt(to / 1000)} (${days} ngày)\n`);
    const t0 = Date.now();
    const report = { pageUrl, from: from.toISOString(), to: to.toISOString(), tabs: [] };

    // 1) Đọc riêng từng tab để xem độ phủ dữ liệu (không mở reel).
    for (const [key, url] of [['reels', reelsTabUrl(pageUrl)], ['videos', videosTabUrl(pageUrl)]]) {
      const col = attachDataCollector(page);
      try {
        const list = await readVideosTab(page, url, 12, { collector: col, from });
        const rows = list.videos.map((v) => ({ id: v.id, dom: { viewsText: v.viewsText, title: v.title }, data: col.map.get(v.id) ?? null }));
        const has = (k) => rows.filter((r) => r.data?.[k] != null).length;
        console.log(`== Tab ${key === 'reels' ? 'Reels' : 'Video'}: ${rows.length} video trên trang, ${list.scrollRounds} lượt cuộn, ${col.info().matched} khối dữ liệu có video`);
        console.log(`   Có giờ đăng: ${has('publishTime')} (${pct(has('publishTime'), rows.length)}) · lượt xem: ${has('views')} · thích: ${has('likes')} · bình luận: ${has('comments')}`);
        console.log(`   Trường tìm thấy: ${JSON.stringify(col.stats)}`);
        for (const r of rows.slice(0, 15)) {
          const d = r.data ?? {};
          console.log(`   - ${r.id} | ${fmt(d.publishTime)} | xem ${d.views ?? r.dom.viewsText ?? '—'} | thích ${d.likes ?? '—'} | bl ${d.comments ?? '—'}`);
        }
        report.tabs.push({ tab: key, listed: rows.length, scrollRounds: list.scrollRounds, fieldStats: col.stats, rows });
      } catch (e) {
        console.log(`== Tab ${key}: lỗi ${e.message}`);
        report.tabs.push({ tab: key, error: e.message });
      } finally {
        col.detach();
      }
    }

    // 2) Đối chiếu: mở 3 reel đầu có dữ liệu bằng cách cũ.
    if (flag('verify')) {
      console.log('\n== Đối chiếu với cách mở từng reel');
      const sample = report.tabs.flatMap((t) => t.rows ?? []).filter((r) => r.data?.publishTime).slice(0, 3);
      report.verify = [];
      for (const r of sample) {
        const v = await readVideo(page, r.id);
        const ok = v.publishTime === r.data.publishTime;
        console.log(`   - ${r.id}: giờ đăng ${ok ? 'KHỚP' : `LỆCH (trang ${fmt(r.data.publishTime)} / reel ${fmt(v.publishTime)})`} · thích ${r.data.likes ?? '—'} / ${v.likesText ?? '—'} · bl ${r.data.comments ?? '—'} / ${v.commentsText ?? '—'}`);
        report.verify.push({ id: r.id, data: r.data, reel: v, timeMatches: ok });
      }
    }

    // 3) Chạy thử đúng như bot quét (cách nhanh) để xem thời gian + chẩn đoán.
    const t1 = Date.now();
    const scanned = await scanPage(page, pageUrl, from, to, { log: () => {} });
    console.log(`\n== Quét thử như bot (cách nhanh): ${scanned.clips.length} clip trong khoảng, mất ${Math.round((Date.now() - t1) / 1000)} giây`);
    console.log(`   Chẩn đoán: ${describeDiag(scanned.diag)}`);
    report.scan = { seconds: Math.round((Date.now() - t1) / 1000), diag: scanned.diag, clips: scanned.clips };

    const dir = path.join(DATA_DIR, 'inspect');
    fs.mkdirSync(dir, { recursive: true });
    const file = path.join(dir, `${new Date().toISOString().replace(/[:.]/g, '-')}.json`);
    fs.writeFileSync(file, JSON.stringify(report, null, 2));
    console.log(`\nTổng thời gian ${Math.round((Date.now() - t0) / 1000)} giây. Báo cáo: ${file}`);
  }
} finally {
  await close();
}
