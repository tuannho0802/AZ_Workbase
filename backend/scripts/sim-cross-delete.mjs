#!/usr/bin/env node
/**
 * KIỂM THỬ TÍCH HỢP: xoá mềm / khôi phục / xoá cứng giữa các module liên kết (CROSS-DELETE).
 * Danh sách case + kết quả mong đợi: "AZ-Workbase Skills/CROSS_DELETE_CASES.md".
 *
 * Dựng 1 mạng dữ liệu nối chéo (nhân viên, phòng ban, vị trí, trạng thái KH / Task, loại phép, UTM, nhóm link, Page,
 * khách hàng + nạp tiền + ghi chú, Task cha / con, đơn nghỉ, chấm công, thông báo), rồi lần lượt xoá mềm -> xoá danh mục
 * cha -> khôi phục -> dùng lại mã -> gộp / xoá cứng. Sau MỖI giai đoạn gọi TOÀN BỘ API GET (tự đọc từ *.controller.ts)
 * và kiểm tra dữ liệu mồ côi. Thoát mã 1 nếu có 5xx / vi phạm.
 *
 * ⚠️ GHI THẲNG vào DB -> CHỈ chạy trên DB LOCAL (script tự chặn DB_HOST khác localhost/127.0.0.1). Nên dump DB trước.
 * Cần: backend đang chạy (`NODE_ENV=development node dist/src/main.js`), đã `npm run migration:run`, DB có sẵn dữ liệu mẫu
 * (ít nhất 1 dòng ở customers, deposits, periodic_tasks, leave_requests, utms, link_groups, link_categories, fanpages...).
 *
 *   npm run sim:cross-delete              # đọc .env.development
 *   SIM_BASE=http://localhost:3001/api npm run sim:cross-delete
 */
import { createRequire } from 'node:module';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const require = createRequire(join(ROOT, 'package.json'));
const jwt = require('jsonwebtoken');
const mysql = require('mysql2/promise');
const env = { ...Object.fromEntries(readFileSync(join(ROOT, process.env.SIM_ENV_FILE ?? '.env.development'), 'utf8').split(/\r?\n/).map((l) => l.match(/^\s*([A-Z0-9_]+)\s*=\s*(.*)\s*$/)).filter(Boolean).map((m) => [m[1], m[2].replace(/^['"]|['"]$/g, '')])), ...process.env };
if (!['localhost', '127.0.0.1', '::1'].includes(env.DB_HOST ?? 'localhost') && env.SIM_FORCE !== '1') {
  console.error(`Từ chối chạy: DB_HOST=${env.DB_HOST} không phải DB local (script GHI THẲNG vào DB). Đặt SIM_FORCE=1 nếu chắc chắn.`);
  process.exit(2);
}
const BASE = env.SIM_BASE ?? `http://localhost:${env.PORT ?? 3001}/api`;
const db = await mysql.createConnection({ host: env.DB_HOST ?? 'localhost', port: Number(env.DB_PORT ?? 3306), user: env.DB_USERNAME, password: env.DB_PASSWORD || undefined, database: env.DB_DATABASE, ...(env.DB_SOCKET ? { socketPath: env.DB_SOCKET } : {}) });
const q = async (sql, p = []) => (await db.query(sql, p))[0];
const one = async (sql, p = []) => (await q(sql, p))[0];
const tok = (id) => jwt.sign({ sub: id }, env.JWT_SECRET, { expiresIn: '1h' });
const ADMIN_ID = Number(env.SIM_ADMIN_ID ?? 1);
const fails = [];
const call = async (method, path, body, quiet = false) => {
  const r = await fetch(BASE + path, { method, headers: { authorization: `Bearer ${tok(ADMIN_ID)}`, 'content-type': 'application/json' }, body: body ? JSON.stringify(body) : undefined });
  let j = null; try { j = await r.json(); } catch {}
  if (r.status >= 500) fails.push(`${method} ${path} -> ${r.status}`);
  return { status: r.status, body: j };
};
const step = async (label, method, path, body, expect) => {
  const r = await call(method, path, body);
  const bad = r.status >= 500 || (expect && !expect(r.status));
  if (bad && r.status < 500) fails.push(`${label}: ${r.status} ${String(r.body?.message ?? '').slice(0, 120)}`);
  console.log(`  ${bad ? '❌' : '·'} ${label}: ${r.status} ${r.status >= 300 ? String(r.body?.message ?? '').slice(0, 140) : ''}`);
  return r;
};
const check = (label, ok, detail = '') => {
  if (!ok) fails.push(`${label} ${detail}`);
  console.log(`  ${ok ? '✓' : '❌'} ${label} ${detail}`);
};
const S = Date.now() % 1e6;
const cols = {};
const clone = async (t, id, over) => {
  cols[t] ??= (await q(`SELECT COLUMN_NAME c FROM information_schema.COLUMNS WHERE TABLE_SCHEMA=DATABASE() AND TABLE_NAME=? AND EXTRA NOT LIKE '%auto_increment%' AND EXTRA NOT LIKE '%GENERATED%'`, [t])).map((r) => r.c);
  const c = cols[t];
  const r = await q(`INSERT INTO ${t} (${c.map((x) => `\`${x}\``).join(',')}) SELECT ${c.map((x) => (x in over ? '?' : `\`${x}\``)).join(',')} FROM ${t} WHERE id=?`, [...c.filter((x) => x in over).map((x) => over[x]), id]);
  return r.insertId;
};
const first = async (t, w = '1=1') => (await one(`SELECT id FROM ${t} WHERE ${w} ORDER BY id LIMIT 1`))?.id;
const mkUser = async (tag, extra = {}) => {
  const r = await call('POST', '/users', { email: `${tag}${S}@t.local`, name: `${tag} ${S}`, password: 'Password@123', role: 'employee', ...extra });
  if (r.status >= 300) throw new Error(`tạo ${tag}: ${r.status} ${JSON.stringify(r.body)}`);
  return r.body.id ?? r.body.data?.id;
};

// ================= DỰNG DỮ LIỆU NỐI CHÉO =================
const D = await clone('departments', await first('departments'), { name: `Phòng ${S}` });
const P = await clone('positions', await first('positions'), { name: `Vị trí ${S}`, code: `pos_${S}`, is_system: 0, department_id: D }).catch(() => clone('positions', 1, { name: `Vị trí ${S}`, is_system: 0 }));
const B = await mkUser('nvb', { employeeCode: `ZB${S}` });
const N = await mkUser('nvn');
await q('UPDATE users SET department_id=?, position_id=?, zk_device_user_id=? WHERE id=?', [D, P, `9${S}`, B]);
const csBase = await one('SELECT id, code FROM customer_statuses WHERE is_system=1 ORDER BY id LIMIT 1');
const CS = await clone('customer_statuses', csBase.id, { name: `TT KH ${S}`, code: `cs${S}`, is_system: 0 });
const tsBase = await first('periodic_task_statuses', 'is_system=1');
const TS = await clone('periodic_task_statuses', tsBase, { name: `TT Task ${S}`, code: `ts${S}`, is_system: 0 });
const ltBase = await one('SELECT id, code FROM leave_types WHERE is_system=1 ORDER BY id LIMIT 1') ?? await one('SELECT id, code FROM leave_types ORDER BY id LIMIT 1');
const LT = await clone('leave_types', ltBase.id, { name: `Loại phép ${S}`, code: `lt${S}`, is_system: 0 });
const U1 = await clone('utms', await first('utms'), { name: `utm_a_${S}`, is_active: 1 });
const U2 = await clone('utms', await first('utms'), { name: `utm_b_${S}`, is_active: 1 });
const LC = await clone('link_categories', await first('link_categories'), { name: `Cat ${S}` });
const LG = await clone('link_groups', await first('link_groups'), { name: `Nhóm ${S}`, category_id: LC });
const F = await clone('fanpages', await first('fanpages'), { name: `Page ${S}`, url: `https://facebook.com/p${S}` });
await q('INSERT INTO fanpage_utms (fanpage_id, utm_id, primary_utm_id) VALUES (?, ?, ?)', [F, U1, U1]);
await q('INSERT INTO fanpage_owners (fanpage_id, user_id) VALUES (?, ?)', [F, B]);
await q('INSERT INTO fanpage_kpi_page_states (fanpage_id, checked_at) VALUES (?, NOW())', [F]).catch((e) => console.log('  page_states:', e.message));
await q('INSERT INTO fanpage_follower_watch (fanpage_id) VALUES (?)', [F]).catch((e) => console.log('  follower_watch:', e.message));
const c0 = await first('customers', 'deleted_at IS NULL');
const mkCus = (n) => clone('customers', c0, { name: `KH${n} ${S}`, phone: `08${String(S).padStart(6, '0')}${n}`.slice(0, 10), status: `cs${S}`, utm_id: U1, fanpage_id: F, department_id: D, sales_user_id: B, marketing_user_id: B });
const C1 = await mkCus(1);
const C2 = await mkCus(2);
await clone('deposits', await first('deposits'), { customer_id: C1 });
await q("INSERT INTO customer_notes (customer_id, note, created_by) VALUES (?, 'n', ?)", [C1, B]).catch((e) => console.log('  note:', e.message));
await q('INSERT INTO customer_group_memberships (customer_id, group_id, joined) VALUES (?, ?, 1)', [C1, LG]);
await q("INSERT INTO fanpage_notes (fanpage_id, note, lead_customer_id) VALUES (?, 'lead', ?)", [F, C1]);
const t0 = await first('periodic_tasks', 'deleted_at IS NULL');
const T1 = await clone('periodic_tasks', t0, { title: `Task cha ${S}`, status_id: TS, department_id: D, primary_assignee_id: B });
const T2 = await clone('periodic_tasks', t0, { title: `Task con ${S}`, status_id: TS, department_id: D });
await q('INSERT INTO periodic_task_links (parent_task_id, child_task_id) VALUES (?, ?)', [T1, T2]);
await q('INSERT INTO periodic_task_customers (task_id, customer_id) VALUES (?, ?), (?, ?)', [T1, C1, T2, C2]);
await q('INSERT INTO periodic_task_secondary_assignees (task_id, user_id) VALUES (?, ?)', [T2, B]).catch((e) => console.log('  sec:', e.message));
const LR = await clone('leave_requests', await first('leave_requests'), { requester_id: B, leave_type: `lt${S}` });
await q("INSERT INTO attendance_logs (device_serial_number, device_user_id, record_time, matched_user_id, source, synced_at) VALUES ('SIM', ?, NOW() - INTERVAL 3 DAY, ?, 'device_push', NOW())", [`9${S}`, B]);
await q("INSERT INTO notifications (user_id, type, entity_type, entity_id, title) VALUES (?, 'customer.updated', 'customer', ?, 'x'), (?, 'task.updated', 'periodic_task', ?, 'y')", [ADMIN_ID, C1, ADMIN_ID, T1]).catch((e) => console.log('  notif:', e.message));
console.log({ B, N, D, P, CS, TS, LT, U1, U2, LC, LG, F, C1, C2, T1, T2, LR });

// ================= QUÉT TOÀN BỘ API GET =================
const walk = (d) => readdirSync(d).flatMap((f) => (statSync(join(d, f)).isDirectory() ? walk(join(d, f)) : f.endsWith('.controller.ts') ? [join(d, f)] : []));
const routes = [...new Set(walk(join(ROOT, 'src/modules')).flatMap((file) =>
  readFileSync(file, 'utf8').split(/(?=@Controller\()/).flatMap((part) => {
    const m = part.match(/^@Controller\(\s*(?:'([^']*)')?/);
    if (!m) return [];
    return [...part.matchAll(/@Get\(\s*(?:'([^']*)')?\s*\)/g)].map((g) => '/' + [m[1], g[1]].filter(Boolean).join('/'));
  }),
))].sort();
const SKIP = /cron|iclock|fanpage-kpi-bot|zk-device\/(status|device-users)|storage|push|:slug|:key|:feedbackId|fonts/;
const sub = (r) => {
  const m = [
    [/^\/customers\/:id/, C1], [/^\/reports\/customer-detail\/:id/, C1], [/^\/periodic-tasks\/:id/, T1], [/^\/utms\/:id/, U1],
    [/^\/fanpages\/:(id|fanpageId)/, F], [/^\/users\/:id/, B], [/^\/link-groups\/:id/, LG], [/^\/departments\/:id/, D],
    [/^\/positions\/:id/, P], [/^\/customer-statuses\/:id/, CS], [/^\/periodic-task-statuses\/:id/, TS], [/^\/leave-types\/:id/, LT],
    [/^\/leave-requests\/:id/, LR], [/^\/periodic-tasks-performance\/users\/:userId/, B],
  ].find(([re]) => re.test(r));
  return m ? r.replace(/:[A-Za-z]+/, m[1]) : null;
};
const paths = routes.filter((r) => !SKIP.test(r)).map((r) => (r.includes(':') ? sub(r) : r)).filter(Boolean);
paths.push(`/periodic-tasks/${T2}`, `/periodic-tasks/${T2}/parents`, `/customers/${C2}`);
const sweep = async (tag) => {
  const by = {}; const five = [];
  for (const p of paths) {
    const x = await call('GET', p, undefined, true);
    by[x.status] = (by[x.status] ?? 0) + 1;
    if (x.status >= 500) five.push(p);
    if (x.status === 404 && !/\/\d+(\/|$)/.test(p)) five.push('404:' + p);
  }
  console.log(`  ${five.length ? '❌' : '✓'} quét ${paths.length} API GET sau "${tag}": ${JSON.stringify(by)}${five.length ? ' 5xx: ' + five.join(' ') : ''}`);
};

console.log('\n[0] Ban đầu'); await sweep('dựng dữ liệu');

console.log('\n[1] Xoá mềm các bên: KH C1, Task cha T1, nhân viên B');
await step('xoá mềm KH C1', 'DELETE', `/customers/${C1}`);
await step('xoá mềm Task cha T1', 'DELETE', `/periodic-tasks/${T1}`);
await step('xoá mềm nhân viên B', 'PATCH', `/users/${B}/soft-delete`);
await sweep('xoá mềm');

console.log('\n[2] Xoá các danh mục cha khi con đang trong Thùng rác');
const notOk = (s) => s >= 400 && s < 500;
await step('xoá trạng thái KH (KH trong Thùng rác, không chọn thay thế) -> phải chặn', 'DELETE', `/customer-statuses/${CS}`, null, notOk);
await step('xoá trạng thái KH (chọn thay thế)', 'DELETE', `/customer-statuses/${CS}?fallbackCode=${csBase.code}`, null, (s) => s < 300);
await step('xoá trạng thái Task (Task trong Thùng rác) -> phải chặn', 'DELETE', `/periodic-task-statuses/${TS}`, null, notOk);
await step('xoá trạng thái Task (chọn thay thế)', 'DELETE', `/periodic-task-statuses/${TS}?fallbackStatusId=${tsBase}`, null, (s) => s < 300);
await step('xoá vị trí (NV trong Thùng rác) -> phải chặn', 'DELETE', `/positions/${P}`, null, notOk);
await step('xoá phòng ban (NV trong Thùng rác) -> phải chặn', 'DELETE', `/departments/${D}`, {}, notOk);
await step('xoá UTM U1 (KH trong Thùng rác) -> phải chặn', 'DELETE', `/utms/${U1}`, null, notOk);
await step('xoá Nhóm link (KH trong Thùng rác) -> phải chặn', 'DELETE', `/link-groups/${LG}`, null, notOk);
await step('xoá category (còn nhóm) -> phải chặn', 'DELETE', `/link-categories/${LC}`, null, notOk);
await step('xoá loại phép đang có đơn -> phải chặn', 'DELETE', `/leave-types/${LT}`, null, notOk);
await step('xoá loại phép (chọn thay thế)', 'DELETE', `/leave-types/${LT}?fallbackCode=${ltBase.code}`, null, (s) => s < 300);
await step('xoá Page F (KH ghi công trực tiếp cho Page, KH trong Thùng rác)', 'DELETE', `/fanpages/${F}`, null, (s) => s < 300);
const fp = await one('SELECT COUNT(*) n FROM customers WHERE fanpage_id=?', [F]);
check('không còn KH trỏ tới Page đã xoá (customers.fanpage_id)', fp.n === 0, `còn ${fp.n}`);
const st = await one('SELECT (SELECT COUNT(*) FROM fanpage_kpi_page_states WHERE fanpage_id=?) a, (SELECT COUNT(*) FROM fanpage_follower_watch WHERE fanpage_id=?) b', [F, F]);
check('không còn trạng thái bot / theo dõi follower của Page đã xoá', st.a + st.b === 0, `page_states ${st.a}, follower_watch ${st.b}`);
await sweep('xoá danh mục cha');

console.log('\n[3] Khôi phục -> dữ liệu phải hợp lệ');
await step('khôi phục KH C1', 'PATCH', `/customers/trash/${C1}/restore`);
await step('khôi phục Task T1', 'PATCH', '/periodic-tasks/trash/restore', { ids: [T1] });
await step('khôi phục nhân viên B', 'PATCH', `/users/trash/${B}/restore`);
const c1 = await one('SELECT status, fanpage_id FROM customers WHERE id=?', [C1]);
check('KH C1 khôi phục có trạng thái còn tồn tại', !!(await one('SELECT id FROM customer_statuses WHERE code=?', [c1.status])), c1.status);
const t1 = await one('SELECT status_id FROM periodic_tasks WHERE id=?', [T1]);
check('Task T1 khôi phục có trạng thái còn tồn tại', !!(await one('SELECT id FROM periodic_task_statuses WHERE id=?', [t1.status_id])));
const lr = await one('SELECT leave_type FROM leave_requests WHERE id=?', [LR]);
check('Đơn nghỉ có loại phép còn tồn tại', !!(await one('SELECT id FROM leave_types WHERE code=?', [lr.leave_type])), lr.leave_type);
await sweep('khôi phục');

console.log('\n[4] Mã máy chấm công / mã nhân viên dùng lại');
await step('map N vào mã máy của B (B đang hoạt động) -> phải chặn', 'POST', '/zk-device/map-user', { userId: N, deviceUserId: `9${S}` }, notOk);
await step('xoá mềm B', 'PATCH', `/users/${B}/soft-delete`);
await step('tạo NV mới trùng mã NV của B (B trong Thùng rác) -> 409', 'POST', '/users', { email: `dup${S}@t.local`, name: 'dup', password: 'Password@123', role: 'employee', employeeCode: `ZB${S}` }, (s) => s === 409);
await step('tạo NV mới trùng EMAIL của B (B trong Thùng rác) -> 409', 'POST', '/users', { email: `nvb${S}@t.local`, name: 'dup', password: 'Password@123', role: 'employee' }, (s) => s === 409);
await step('map N vào mã máy của B (B trong Thùng rác) -> được', 'POST', '/zk-device/map-user', { userId: N, deviceUserId: `9${S}` }, (s) => s < 300);
await step('khôi phục B (mã máy đã thuộc N)', 'PATCH', `/users/trash/${B}/restore`);
const holders = await q('SELECT id FROM users WHERE zk_device_user_id=? AND deleted_at IS NULL', [`9${S}`]);
check('sau khôi phục chỉ 1 nhân viên hoạt động giữ mã máy', holders.length === 1, JSON.stringify(holders.map((h) => h.id)));
await step('xoá mềm B', 'PATCH', `/users/${B}/soft-delete`);
await step('xoá cứng B', 'DELETE', `/users/trash/${B}/hard-delete`, null, (s) => s < 300);
await step('chạy khớp lại chấm công', 'POST', '/zk-device/rematch');
const stolen = await one('SELECT COUNT(*) n FROM attendance_logs WHERE device_serial_number=? AND device_user_id=? AND matched_user_id=?', ['SIM', `9${S}`, N]);
check('chấm công cũ của B (đã xoá cứng) KHÔNG bị gán sang N', stolen.n === 0, `gán nhầm ${stolen.n}`);
await step('tạo NV mới mang lại mã NV của B (B đã xoá cứng) -> được', 'POST', '/users', { email: `reuse${S}@t.local`, name: 'reuse', password: 'Password@123', role: 'employee', employeeCode: `ZB${S}` }, (s) => s < 300);
const maxId = await one('SELECT MAX(id) m FROM users');
check('ID mới không dùng lại ID đã xoá cứng', maxId.m > B, `B=${B}, max=${maxId.m}`);
await sweep('mã dùng lại');

console.log('\n[5] Xoá cứng + gộp');
await step('xoá mềm KH C1', 'DELETE', `/customers/${C1}`);
await step('gộp UTM U1 -> U2 (KH trong Thùng rác đi theo)', 'POST', `/utms/${U1}/merge`, { targetId: U2 }, (s) => s < 300);
check('KH trong Thùng rác đã sang UTM đích', (await one('SELECT utm_id FROM customers WHERE id=?', [C1])).utm_id === U2);
await step('xoá cứng KH C1', 'DELETE', `/customers/trash/${C1}/hard-delete`, null, (s) => s < 300);
await step('xoá mềm Task cha T1', 'DELETE', `/periodic-tasks/${T1}`);
await step('xoá cứng Task cha T1', 'DELETE', '/periodic-tasks/trash/bulk', { ids: [T1] }, (s) => s < 300);
await step('xoá phòng ban D (chuyển NV sang phòng khác)', 'DELETE', `/departments/${D}`, { moveUsersToDepartmentId: await first('departments', `id<>${D}`) }, (s) => s < 300);
const orphan = await one(`SELECT
  (SELECT COUNT(*) FROM periodic_task_customers WHERE customer_id=?) ptc,
  (SELECT COUNT(*) FROM customer_group_memberships WHERE customer_id=?) cgm,
  (SELECT COUNT(*) FROM periodic_task_links WHERE parent_task_id=?) ptl,
  (SELECT COUNT(*) FROM notifications WHERE entity_type='customer' AND entity_id=?) nc`, [C1, C1, T1, C1]);
check('không còn liên kết mồ côi tới KH / Task đã xoá cứng', orphan.ptc + orphan.cgm + orphan.ptl === 0, JSON.stringify(orphan));
await sweep('xoá cứng');
await step('mở thông báo trỏ tới KH đã xoá cứng', 'GET', '/notifications');

console.log(`\n=== VI PHẠM / 5xx: ${fails.length}`);
fails.forEach((f) => console.log('  ' + f));
await db.end();
process.exit(fails.length ? 1 : 0);
