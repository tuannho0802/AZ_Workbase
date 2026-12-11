// v1.1.9 - CHẠY NHIỀU MÁY (VPS): mỗi máy chạy Tool có 1 MÃ MÁY cố định (lưu ở data/state.json) + TÊN tự đặt (vd "A4").
// Web dùng mã máy để biết có mấy máy đang chạy và chia Page cho từng máy; tên máy sửa được ở cả web lẫn Tool (bên đổi sau thắng).
//
// Sao chép nguyên thư mục bot / ảnh đĩa VPS sang máy khác: state.json bị chép theo -> 2 máy cùng mã = web tưởng 1 máy. Nên mã máy
// gắn với tên máy Windows (os.hostname()): tên máy khác -> tự sinh mã mới và bỏ tên cũ (tên đó là của máy gốc).
import crypto from 'node:crypto';
import os from 'node:os';
import { readState, writeState } from './common.mjs';

export const AGENT_ID_RE = /^[A-Za-z0-9_-]{4,24}$/;
export const AGENT_NAME_MAX = 40;

export const newAgentId = () => crypto.randomBytes(6).toString('hex');

/** Tên máy hợp lệ: gộp khoảng trắng, tối đa 40 ký tự; rỗng -> null. */
export const cleanName = (v) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, AGENT_NAME_MAX) || null;

/**
 * Mã + tên máy của Tool này. Chưa có / chép từ máy khác (tên máy Windows khác) -> sinh mã mới.
 * Trả { id, host, name, nameAt?, cloned? } (cloned = vừa phát hiện bị chép từ máy khác).
 */
export function loadAgentIdentity({ host = os.hostname(), read = readState, write = writeState } = {}) {
  const a = read().agent;
  if (a && AGENT_ID_RE.test(a.id ?? '') && a.host === host) return { id: a.id, host, name: a.name ?? null, ...(a.nameAt ? { nameAt: a.nameAt } : {}) };
  const cloned = !!(a && AGENT_ID_RE.test(a.id ?? ''));
  const next = { id: newAgentId(), host, name: null, createdAt: new Date().toISOString() };
  write({ agent: next });
  return { id: next.id, host, name: null, ...(cloned ? { cloned: true, previousHost: a.host ?? null } : {}) };
}

/** Đặt tên máy ở Tool. Trả identity mới. */
export function setAgentName(ident, name, { now = new Date(), write = writeState } = {}) {
  const next = { ...ident, name: cleanName(name), nameAt: now.toISOString() };
  delete next.cloned;
  delete next.previousHost;
  write({ agent: { id: next.id, host: next.host, name: next.name, nameAt: next.nameAt } });
  return next;
}

/**
 * Web trả tên máy đã đồng bộ (kèm mốc đổi). Web đổi sau Tool -> Tool nhận tên của web. Trả identity mới hoặc null (không đổi).
 */
export function adoptServerName(ident, server, { write = writeState } = {}) {
  if (!server || server.id !== ident.id || !server.nameAt) return null;
  const serverName = cleanName(server.name);
  if (ident.nameAt && server.nameAt <= ident.nameAt) return null;
  if (serverName === ident.name && server.nameAt === ident.nameAt) return null;
  const next = { ...ident, name: serverName, nameAt: server.nameAt };
  write({ agent: { id: next.id, host: next.host, name: next.name, nameAt: next.nameAt } });
  return next;
}

/** Trường gửi kèm heartbeat. */
export const agentFields = (ident) => ({
  agentId: ident.id,
  agentName: ident.name ?? '',
  ...(ident.nameAt ? { agentNameAt: ident.nameAt } : {}),
});
