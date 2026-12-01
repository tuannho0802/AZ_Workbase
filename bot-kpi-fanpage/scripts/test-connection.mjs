// Bộ cài gọi file này khi bấm "Thu ket noi" (chạy bằng node.exe giải nén tạm, cùng thư mục với api.mjs).
// Địa chỉ + mã bí mật truyền qua biến môi trường AZ_TEST_URL / AZ_TEST_SECRET (không lộ trên dòng lệnh).
// In ra 1 dòng CHỈ ASCII (Inno Setup đọc theo bảng mã ANSI). Mã thoát 0 = OK.
import { createApi, normalizeApiUrl } from './api.mjs';

const url = process.env.AZ_TEST_URL || '';
const secret = process.env.AZ_TEST_SECRET || '';
const out = (ok, msg) => {
  console.log(msg);
  process.exit(ok ? 0 : 1);
};
if (!/^https?:\/\//i.test(url)) out(false, 'Dia chi API phai bat dau bang http:// hoac https://');
if (!secret) out(false, 'Chua nhap ma bi mat');
const { base } = normalizeApiUrl(url);
const api = createApi(url, secret);
try {
  await api.ping();
  let pages = '';
  try {
    pages = `, ${(await api.listPages()).length} Page Facebook`;
  } catch {}
  out(true, `OK: ket noi ${base} thanh cong, ma bi mat dung${pages}.`);
} catch (e) {
  const s = e.status;
  const raw = String(e.message || '');
  // Thứ tự quan trọng: các nguyên nhân CỤ THỂ trước, "trang HTML chung chung" sau cùng.
  if (/Vercel Firewall/.test(raw))
    out(false, `Vercel Firewall dang CHAN bot (HTTP ${s}). Trinh duyet vao duoc nhung bot thi khong. Vercel > backend > Firewall: tat Bot Protection/Attack Challenge, hoac them rule Bypass cho /api/fanpage-kpi-bot/.`);
  if (/không có deployment/.test(raw)) out(false, 'Vercel bao khong co deployment o dia chi nay. Kiem tra lai domain backend (Vercel > backend > Settings > Domains).');
  if (/lỗi\/crash/.test(raw)) out(false, 'Backend dang bi loi/crash. Xem Vercel > backend > Logs.');
  if (/domain FRONTEND|trang HTML/.test(raw)) {
    const extra = (raw.match(/\(HTTP [^)]*\)/)?.[0] || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').replace(/[^\x20-\x7e]/g, '');
    out(false, `Dia chi tra ve trang HTML, khong phai API ${extra}. Neu mo link nay bang trinh duyet tren CUNG may thay JSON thi co proxy/tuong lua/Vercel Firewall chan bot; neu khong thi dang dung domain frontend.`);
  }
  if (/Deployment Protection/.test(raw)) out(false, 'Vercel dang chan (Deployment Protection). Dung domain PRODUCTION cua backend.');
  if (s === 401) out(false, 'Sai ma bi mat: khong giong FANPAGE_KPI_BOT_SECRET tren backend.');
  if (s === 503) out(false, 'Backend chua dat bien FANPAGE_KPI_BOT_SECRET (Vercel > Environment Variables > Redeploy).');
  if (s === 404) out(false, 'Khong thay API bot: sai dia chi, hoac backend ban cu chua deploy.');
  if (/ENOTFOUND|EAI_AGAIN/.test(raw)) out(false, 'Khong tim thay domain. Kiem tra lai dia chi / mang Internet.');
  if (/ECONNREFUSED/.test(raw)) out(false, 'Khong ket noi duoc (backend chua chay? neu thu local: cd backend && npm run start:dev).');
  out(false, `Loi ket noi${s ? ` (HTTP ${s})` : ''}. Xem lai dia chi va ma bi mat.`);
}
