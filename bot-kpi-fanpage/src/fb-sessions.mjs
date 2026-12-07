// Kho PHIÊN ĐĂNG NHẬP Facebook (v1.0.3): 1 phiên ĐANG DÙNG + tối đa N phiên DỰ PHÒNG (tài khoản Facebook khác).
//
//  - Phiên đang dùng vẫn là SESSION_FILE (fb-session.json) như các bản trước -> nâng cấp không mất đăng nhập.
//  - Phiên dự phòng: fb-sessions/<id>.json (cùng định dạng storageState của Playwright).
//  - fb-sessions/index.json: nhãn, id tài khoản Facebook (cookie c_user), lúc lưu, kết quả KIỂM TRA THẬT gần nhất.
//  - Phiên đang dùng hỏng (đăng xuất / bị bắt xác minh) -> `promoteBackup()` đổi sang 1 phiên dự phòng còn tốt; phiên hỏng
//    được giữ lại ở danh sách dự phòng (đánh dấu hỏng) để đăng nhập lại sau, không bị xoá.
// File chỉ chứa cookie (không bao giờ có mật khẩu). Thư mục dữ liệu chỉ SYSTEM + Administrators đọc được (bộ cài đặt quyền).
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, SESSION_FILE } from './paths.mjs';

export const SESSIONS_DIR = path.join(DATA_DIR, 'fb-sessions');
const INDEX_FILE = path.join(SESSIONS_DIR, 'index.json');
/** Cửa sổ đăng nhập (login.mjs, tiến trình riêng) vừa lưu phiên -> agent thấy file này mới hơn lần kiểm tra thì kiểm tra lại ngay. */
export const MANUAL_LOGIN_MARK = path.join(SESSIONS_DIR, 'manual-login.json');
export const markManualLogin = () => writeJsonAtomic(MANUAL_LOGIN_MARK, { at: new Date().toISOString() });
export const ACTIVE_ID = 'active';
/** Trạng thái kiểm tra: ok = vào được Facebook; logged_out = bị đăng xuất; checkpoint = Facebook bắt xác minh / captcha / khoá. */
export const BAD_STATUSES = new Set(['logged_out', 'checkpoint', 'missing']);

function writeJsonAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, file);
}
const readJson = (file) => {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return undefined;
  }
};

/** Id tài khoản Facebook trong phiên (cookie c_user) - để phân biệt các tài khoản dự phòng. */
export const accountIdOf = (state) =>
  state?.cookies?.find((c) => c.name === 'c_user' && /facebook\.com$/.test(String(c.domain).replace(/^\./, '')))?.value ?? null;
export const isLoggedInState = (state) => !!accountIdOf(state);

function readIndex() {
  const v = readJson(INDEX_FILE) ?? {};
  return { active: v.active ?? {}, backups: Array.isArray(v.backups) ? v.backups : [] };
}
const writeIndex = (idx) => writeJsonAtomic(INDEX_FILE, idx);
const backupFile = (id) => path.join(SESSIONS_DIR, `${id}.json`);
const safeId = (id) => /^[a-z0-9-]{4,40}$/.test(String(id)) && id !== ACTIVE_ID;

export const readActiveState = () => readJson(SESSION_FILE);
export function readSessionState(id) {
  if (id === ACTIVE_ID) return readActiveState();
  if (!safeId(id)) return undefined;
  return readJson(backupFile(id));
}

/** Danh sách phiên cho giao diện / báo web (không có cookie). */
export function listSessions() {
  const idx = readIndex();
  const active = readActiveState();
  const out = [];
  out.push({
    id: ACTIVE_ID,
    active: true,
    exists: !!active,
    accountId: accountIdOf(active),
    label: idx.active.label ?? '',
    savedAt: idx.active.savedAt ?? fileTime(SESSION_FILE),
    lastCheck: idx.active.lastCheck ?? null,
  });
  for (const b of idx.backups) {
    const st = readJson(backupFile(b.id));
    out.push({ id: b.id, active: false, exists: !!st, accountId: accountIdOf(st) ?? b.accountId ?? null, label: b.label ?? '', savedAt: b.savedAt ?? null, lastCheck: b.lastCheck ?? null });
  }
  return out;
}

function fileTime(f) {
  try {
    return fs.statSync(f).mtime.toISOString();
  } catch {
    return null;
  }
}

/** Ghi phiên đang dùng (giữ nhãn / kết quả kiểm tra nếu vẫn là cùng tài khoản). */
export function writeActiveState(state, { label, check } = {}) {
  writeJsonAtomic(SESSION_FILE, state);
  const idx = readIndex();
  // Tài khoản này đang nằm trong danh sách dự phòng -> bỏ bản dự phòng đó (không giữ 2 bản cùng tài khoản).
  const acc = accountIdOf(state);
  for (const b of idx.backups.filter((x) => acc && x.accountId === acc)) fs.rmSync(backupFile(b.id), { force: true });
  idx.backups = idx.backups.filter((x) => !acc || x.accountId !== acc);
  const sameAccount = idx.active.accountId && idx.active.accountId === accountIdOf(state);
  idx.active = {
    ...(sameAccount ? idx.active : {}),
    accountId: accountIdOf(state),
    savedAt: new Date().toISOString(),
    ...(label !== undefined ? { label } : {}),
    ...(check ? { lastCheck: check } : {}),
  };
  writeIndex(idx);
}

/** Thêm 1 phiên dự phòng. Trùng tài khoản với phiên đã có -> ghi đè phiên đó (không tạo bản trùng). */
export function saveBackup(state, { label = '', max = 3, check } = {}) {
  if (!isLoggedInState(state)) throw new Error('Phiên chưa đăng nhập Facebook (không có cookie c_user).');
  const acc = accountIdOf(state);
  const idx = readIndex();
  if (idx.active.accountId === acc && fs.existsSync(SESSION_FILE))
    throw new Error('Tài khoản này đang là phiên ĐANG DÙNG. Đăng nhập 1 tài khoản Facebook khác để làm dự phòng.');
  let entry = idx.backups.find((b) => b.accountId === acc);
  if (!entry) {
    if (idx.backups.length >= max) throw new Error(`Đã đủ ${max} phiên dự phòng. Xoá bớt 1 phiên hoặc tăng số phiên dự phòng tối đa.`);
    entry = { id: randomUUID().slice(0, 8) };
    idx.backups.push(entry);
  }
  Object.assign(entry, { accountId: acc, savedAt: new Date().toISOString(), ...(label ? { label } : {}), ...(check ? { lastCheck: check } : {}) });
  writeJsonAtomic(backupFile(entry.id), state);
  writeIndex(idx);
  return entry.id;
}

/** Lưu lại cookie mới nhất của 1 phiên dự phòng (Facebook làm mới cookie định kỳ). */
export function writeBackupState(id, state) {
  if (!safeId(id) || !isLoggedInState(state)) return false;
  const idx = readIndex();
  const b = idx.backups.find((x) => x.id === id);
  if (!b || (b.accountId && b.accountId !== accountIdOf(state))) return false;
  writeJsonAtomic(backupFile(id), state);
  return true;
}

export function removeBackup(id) {
  if (!safeId(id)) throw new Error('Phiên không hợp lệ');
  const idx = readIndex();
  idx.backups = idx.backups.filter((b) => b.id !== id);
  fs.rmSync(backupFile(id), { force: true });
  writeIndex(idx);
}

export function setLabel(id, label) {
  const idx = readIndex();
  const v = String(label ?? '').slice(0, 60);
  if (id === ACTIVE_ID) idx.active.label = v;
  else {
    const b = idx.backups.find((x) => x.id === id);
    if (!b) throw new Error('Không tìm thấy phiên');
    b.label = v;
  }
  writeIndex(idx);
}

/** Ghi kết quả kiểm tra thật của 1 phiên. */
export function recordCheck(id, check) {
  const idx = readIndex();
  if (id === ACTIVE_ID) idx.active.lastCheck = check;
  else {
    const b = idx.backups.find((x) => x.id === id);
    if (!b) return;
    b.lastCheck = check;
  }
  writeIndex(idx);
}

/**
 * Đổi phiên dự phòng `id` thành phiên đang dùng. Phiên đang dùng cũ (nếu có) chuyển xuống dự phòng (kèm kết quả kiểm tra,
 * thường là "hỏng") để đăng nhập lại sau. Trả id mới của phiên cũ trong danh sách dự phòng (hoặc null).
 */
export function promoteBackup(id) {
  if (!safeId(id)) throw new Error('Phiên không hợp lệ');
  const idx = readIndex();
  const entry = idx.backups.find((b) => b.id === id);
  const next = readJson(backupFile(id));
  if (!entry || !next) throw new Error('Không tìm thấy phiên dự phòng');
  const prevState = readActiveState();
  const prevMeta = idx.active;
  idx.backups = idx.backups.filter((b) => b.id !== id);
  let demotedId = null;
  if (prevState && isLoggedInState(prevState)) {
    demotedId = id; // dùng lại id (file) của phiên vừa được đổi lên
    idx.backups.push({ id: demotedId, accountId: accountIdOf(prevState), label: prevMeta.label ?? '', savedAt: prevMeta.savedAt ?? null, lastCheck: prevMeta.lastCheck ?? null });
    writeJsonAtomic(backupFile(demotedId), prevState);
  } else fs.rmSync(backupFile(id), { force: true });
  writeJsonAtomic(SESSION_FILE, next);
  idx.active = { accountId: accountIdOf(next), label: entry.label ?? '', savedAt: entry.savedAt ?? null, lastCheck: entry.lastCheck ?? null };
  writeIndex(idx);
  return demotedId;
}

/** Phiên dự phòng nên thử trước: chưa bị đánh dấu hỏng, kiểm tra OK gần nhất trước. */
export function backupCandidates() {
  const score = (s) => (s.lastCheck?.status === 'ok' ? 0 : !s.lastCheck ? 1 : BAD_STATUSES.has(s.lastCheck.status) ? 3 : 2);
  return listSessions()
    .filter((s) => !s.active && s.exists)
    .sort((a, b) => score(a) - score(b) || String(b.lastCheck?.at ?? '').localeCompare(String(a.lastCheck?.at ?? '')));
}

/** Tóm tắt gửi web (không có cookie / id tài khoản đầy đủ). */
export function sessionSummary() {
  const all = listSessions();
  const active = all[0];
  const backups = all.slice(1).filter((s) => s.exists);
  const mask = (acc) => (acc ? `…${String(acc).slice(-4)}` : null);
  return {
    activeAccount: mask(active.accountId),
    activeLabel: active.label || null,
    backups: backups.length,
    healthyBackups: backups.filter((s) => !BAD_STATUSES.has(s.lastCheck?.status)).length,
  };
}
