/**
 * Bot v1.1.9 chạy trên NHIỀU máy (VPS): chia Page giữa các máy - HÀM THUẦN (không DB, người gọi truyền `now`).
 *
 * Quy tắc:
 *  - Máy "đang làm việc" = liên lạc trong 5 phút gần nhất (hoặc 2.5 chu kỳ liên lạc máy đó báo, nếu dài hơn) và không bị TẮT
 *    bằng nút nguồn. Tắt bằng nút nguồn -> Page chuyển NGAY; mất liên lạc (sập / mất mạng) quá 5 phút -> Page chuyển sang máy
 *    còn lại. Phiên Facebook của máy hỏng (đăng xuất / bắt xác minh) cũng vậy. Máy sống lại / đăng nhập lại thì nhận lại phần
 *    của mình. Bot hỏi lại web khi hết hàng đợi -> nhận thêm Page của máy vừa chết.
 *  - Chỉ 1 máy (hoặc bot cũ chưa gửi mã máy) -> máy đó quét TẤT CẢ (giữ nguyên như trước).
 *  - Page gán TAY cho máy đang làm việc -> giữ đúng máy đó. Page còn lại (tự động / gán cho máy đã ngừng) -> lần lượt chia cho
 *    máy đang ít Page nhất (thứ tự máy theo tên rồi mã) -> 2/3/4 máy được chia đều, kết quả luôn giống nhau mọi lần tính.
 */
import type { BotHeartbeat } from './fanpage-kpi-bot-state';

export const AGENT_ACTIVE_MS = 5 * 60 * 1000;
/** Mã máy của bot cũ (chưa gửi `agentId`). */
export const LEGACY_AGENT = 'default';
export const AGENT_NAME_MAX = 40;

export interface AgentRef {
  id: string;
  name?: string | null;
}

/** Phiên Facebook của máy hỏng (đăng xuất / bắt xác minh / chưa đăng nhập) -> máy đó không quét được. */
const FB_DEAD = new Set(['logged_out', 'checkpoint', 'missing']);
export const agentFbDead = (hb: Pick<BotHeartbeat, 'facebook'> | null | undefined) => FB_DEAD.has(hb?.facebook?.status ?? '');

/**
 * Máy còn được tính khi chia Page: liên lạc trong 5 phút (hoặc 2.5 chu kỳ liên lạc nếu dài hơn), chưa bị tắt và phiên Facebook
 * KHÔNG hỏng. Phiên hỏng -> Page của máy đó dồn sang máy còn lại; đăng nhập lại xong (bot kiểm tra phiên tốt) -> nhận lại phần cũ.
 */
export function isAgentActive(hb: Pick<BotHeartbeat, 'at' | 'status' | 'pollSeconds' | 'facebook'> | null | undefined, now: Date): boolean {
  if (!hb || hb.status === 'stopped' || agentFbDead(hb)) return false;
  const window = Math.max(AGENT_ACTIVE_MS, (hb.pollSeconds ?? 60) * 2500);
  return now.getTime() - new Date(hb.at).getTime() <= window;
}

/** Thứ tự cố định của các máy: theo tên (A4 < A12 theo số tự nhiên), không tên thì theo mã. */
export function sortAgents<T extends AgentRef>(agents: T[]): T[] {
  const label = (a: AgentRef) => (a.name?.trim() || a.id).toLowerCase();
  return [...agents].sort((a, b) => label(a).localeCompare(label(b), 'vi', { numeric: true }) || a.id.localeCompare(b.id));
}

/**
 * Chia Page cho các máy đang làm việc. Trả Map<fanpageId, agentId>; trả null khi KHÔNG cần chia (0-1 máy) -> mọi máy quét hết.
 * `manual`: Page gán tay (fanpageId -> agentId).
 */
export function splitPages(pageIds: number[], active: AgentRef[], manual: Map<number, string> = new Map()): Map<number, string> | null {
  const agents = sortAgents(active);
  if (agents.length <= 1) return null;
  const ids = new Set(agents.map((a) => a.id));
  const count = new Map(agents.map((a) => [a.id, 0]));
  const out = new Map<number, string>();
  const sorted = [...new Set(pageIds)].sort((a, b) => a - b);
  for (const p of sorted) {
    const m = manual.get(p);
    if (m && ids.has(m)) {
      out.set(p, m);
      count.set(m, count.get(m)! + 1);
    }
  }
  for (const p of sorted) {
    if (out.has(p)) continue;
    let best = agents[0].id;
    for (const a of agents) if (count.get(a.id)! < count.get(best)!) best = a.id;
    out.set(p, best);
    count.set(best, count.get(best)! + 1);
  }
  return out;
}

/** Page 1 máy phải quét. null = quét tất cả (chỉ 1 máy / bot cũ / máy chưa được tính - vd vừa bật, chưa có trong danh sách). */
export function pagesOfAgent(agentId: string | null | undefined, pageIds: number[], active: AgentRef[], manual?: Map<number, string>): number[] | null {
  if (!agentId || agentId === LEGACY_AGENT) return null;
  // Máy đang hỏi chắc chắn đang chạy -> luôn tính vào việc chia (kể cả lần liên lạc đầu tiên).
  const list = active.some((a) => a.id === agentId) ? active : [...active, { id: agentId }];
  const split = splitPages(pageIds, list, manual);
  if (!split) return null;
  return pageIds.filter((id) => split.get(id) === agentId);
}

/**
 * "Chia đều lại": gán tay lần lượt từng Page (theo id) cho các máy đang làm việc -> mỗi máy 1 phần bằng nhau, cố định kể cả
 * khi sau đó có máy bật / tắt. Trả Map<fanpageId, agentId> (rỗng khi ít hơn 2 máy).
 */
export function evenAssignments(pageIds: number[], active: AgentRef[]): Map<number, string> {
  const agents = sortAgents(active);
  const out = new Map<number, string>();
  if (agents.length < 2) return out;
  [...new Set(pageIds)].sort((a, b) => a - b).forEach((p, i) => out.set(p, agents[i % agents.length].id));
  return out;
}

/** Tên máy hợp lệ: bỏ khoảng trắng thừa, tối đa 40 ký tự; rỗng -> null (hiện theo tên máy Windows). */
export function cleanAgentName(v: unknown): string | null {
  const s = String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, AGENT_NAME_MAX);
  return s || null;
}

/** Mã máy hợp lệ do bot gửi (chữ, số, gạch; 4-24 ký tự - vừa khoá chống trùng thông báo). Sai -> null (coi như bot cũ). */
export function cleanAgentId(v: unknown): string | null {
  const s = String(v ?? '').trim();
  return /^[A-Za-z0-9_-]{4,24}$/.test(s) && s !== LEGACY_AGENT ? s : null;
}
