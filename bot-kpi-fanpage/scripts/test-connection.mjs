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
  if (/domain FRONTEND|trang HTML/.test(raw)) out(false, 'Dia chi nay la trang web (frontend), khong phai API. Dung domain BACKEND + /api.');
  if (/Deployment Protection/.test(raw)) out(false, 'Vercel dang chan (Deployment Protection). Dung domain PRODUCTION cua backend.');
  if (s === 401) out(false, 'Sai ma bi mat: khong giong FANPAGE_KPI_BOT_SECRET tren backend.');
  if (s === 503) out(false, 'Backend chua dat bien FANPAGE_KPI_BOT_SECRET (Vercel > Environment Variables > Redeploy).');
  if (s === 404) out(false, 'Khong thay API bot: sai dia chi, hoac backend ban cu chua deploy.');
  if (/ENOTFOUND|EAI_AGAIN/.test(raw)) out(false, 'Khong tim thay domain. Kiem tra lai dia chi / mang Internet.');
  if (/ECONNREFUSED/.test(raw)) out(false, 'Khong ket noi duoc (backend chua chay? neu thu local: cd backend && npm run start:dev).');
  out(false, `Loi ket noi${s ? ` (HTTP ${s})` : ''}. Xem lai dia chi va ma bi mat.`);
}
