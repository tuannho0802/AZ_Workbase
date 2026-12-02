// Quét thử 1 Page mà KHÔNG cần web (không gọi API, không gửi gì): in số liệu ra màn hình để so với Facebook.
//   npm run scan-page -- "<link Page>"            -> quét ngày KPI hôm qua (9:00 hôm qua -> 9:00 hôm nay, khung đã chốt gần nhất)
//   npm run scan-page -- "<link Page>" 2026-11-29 -> quét đúng ngày KPI 29/11 (9:00 29/11 -> 9:00 30/11)
//   npm run scan-page -- "<link Page>" today      -> quét ngày KPI hiện tại (từ 9:00 hôm nay tới bây giờ, tạm tính)
import './common.mjs';
import { openBrowser } from './browser.mjs';
import { describeDiag, scanPage } from './facebook.mjs';
import { addDays, kpiDateOf, kpiWindow } from './kpi-time.mjs';

const [pageUrl, dateArg] = process.argv.slice(2);
if (!pageUrl || !/^https?:\/\//.test(pageUrl)) {
  console.log('Cách dùng: npm run scan-page -- "<link Page Facebook>" [YYYY-MM-DD | today]');
  process.exit(1);
}
const startHour = Number(process.env.KPI_START_HOUR || 9);
const now = new Date();
const date = dateArg === 'today' ? kpiDateOf(now, startHour) : dateArg || addDays(kpiDateOf(now, startHour), -1);
if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
  console.log('Ngày phải có dạng YYYY-MM-DD, ví dụ 2026-11-29, hoặc chữ today');
  process.exit(1);
}
const { start, end } = kpiWindow(date, startHour);
const to = end > now ? now : end;
const fmt = (d) => d.toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' });
console.log(`Quét: ${pageUrl}\nNgày KPI ${date}: ${fmt(start)} -> ${fmt(to)}${end > now ? ' (tạm tính)' : ''}\n`);

const { page, close } = await openBrowser();
try {
  const { clips, followers, diag } = await scanPage(page, pageUrl, start, to, { log: console.log });
  const sum = (k) => clips.reduce((a, c) => a + c[k], 0);
  console.log('================ KẾT QUẢ ================');
  console.log(`Follower       : ${followers ?? 'không đọc được'}`);
  console.log(`Số clip        : ${clips.length}`);
  console.log(`Tổng lượt xem  : ${sum('views').toLocaleString('vi-VN')}`);
  console.log(`Tổng lượt thích: ${sum('likes')}`);
  console.log(`Tổng bình luận : ${sum('comments')}`);
  console.log(`Tổng chia sẻ   : ${clips.reduce((a, c) => a + (c.shares ?? 0), 0)} (${clips.filter((c) => c.shares == null).length} clip chưa đọc được)`);
  console.log(`Chẩn đoán      : ${describeDiag(diag)}`);
  console.log('=========================================');
  for (const c of clips) {
    console.log(`- ${fmt(new Date(c.publishedAt))} | ${c.viewsText ?? c.views} view | ${c.likes} thích | ${c.comments} bình luận | ${c.shares ?? '?'} chia sẻ | ${c.title ?? ''}`);
    console.log(`  ${c.url}`);
  }
} finally {
  await close();
}
