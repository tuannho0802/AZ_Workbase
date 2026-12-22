import { assertLocal } from './_local-only.mjs';
// (lượt thứ N > 5) KHÔNG được phép đăng nhập thành công. CHỈ localhost.
const [base, nStr, xff] = process.argv.slice(2);
assertLocal(base);
const N = Number(nStr || 20);
const h = { 'Content-Type': 'application/json', ...(xff ? { 'X-Forwarded-For': xff } : {}) };
const guesses = Array.from({ length: N }, (_, i) => (i === N - 1 ? 'Password@123' : 'Wrong' + i));
const res = await Promise.all(guesses.map((p) => fetch(`${base}/auth/login`, { method: 'POST', headers: h, body: JSON.stringify({ email: 'admin@azworkbase.com', password: p }) }).then(async (r) => ({ s: r.status, d: await r.json().catch(() => ({})) }))));
const by = {};
for (const r of res) { const k = `${r.s}:${r.d.code || (r.s === 200 ? 'OK' : '-')}`; by[k] = (by[k] || 0) + 1; }
console.log(`N=${N}`, JSON.stringify(by), '| mật khẩu đúng (lượt cuối):', res[N - 1].s === 200 ? 'ĐĂNG NHẬP ĐƯỢC' : `bị chặn (${res[N - 1].s} ${res[N - 1].d.code || ''})`);
