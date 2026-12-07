/**
 * Client gọi "ZK Local Bridge" (backend/scripts/zk-local-bridge.ts) - script chạy trong mạng LAN công ty, mở cổng
 * 127.0.0.1:4777 trên máy của người dùng. Bridge trả lời VÀ máy chấm công với tới được => máy đang chung mạng.
 *
 * ⚠️ CỐ Ý dùng fetch thuần, KHÔNG dùng axiosInstance: tránh gắn JWT của hệ thống vào request gửi tới bridge.
 */
export interface BridgeHealth {
  ok: boolean;
  deviceReachable: boolean;
  busy?: boolean;
  deviceIp?: string;
  logCounts?: number | null;
  reason?: string;
}

export interface BridgePullResult {
  ok: boolean;
  totalOnDevice: number;
  invalid: number;
  users: Array<{ userId: string; name: string }>;
  logs: Array<{ deviceUserId: string; userSn: number | null; recordTime: string }>;
}

const BRIDGE_URL = (process.env.NEXT_PUBLIC_ZK_BRIDGE_URL || 'http://127.0.0.1:4777').replace(/\/$/, '');

async function bridgeFetch(path: string, init: RequestInit, timeoutMs: number): Promise<Response> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(`${BRIDGE_URL}${path}`, { ...init, signal: ctrl.signal, cache: 'no-store' });
  } finally {
    clearTimeout(timer);
  }
}

/** null = không có bridge trên máy này (hoặc trình duyệt chặn) - KHÔNG phải lỗi, chỉ là không hiện nút. */
export async function probeBridge(): Promise<BridgeHealth | null> {
  try {
    const res = await bridgeFetch('/health', { method: 'GET' }, 6000);
    if (!res.ok) return null;
    return (await res.json()) as BridgeHealth;
  } catch {
    return null;
  }
}

export async function pullFromBridge(range?: { from?: string; to?: string }): Promise<BridgePullResult> {
  // Đọc cả bảng log từ máy có thể mất vài chục giây -> timeout rộng.
  const res = await bridgeFetch(
    '/pull',
    { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(range || {}) },
    5 * 60 * 1000,
  );
  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.ok) throw new Error(data?.error || `Bridge lỗi (${res.status})`);
  return data as BridgePullResult;
}
