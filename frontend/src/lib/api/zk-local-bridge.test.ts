import { describe, it, expect, vi, afterEach } from 'vitest';
import { probeBridge, pullFromBridge } from './zk-local-bridge';

describe('zk-local-bridge client', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('probeBridge: không có bridge (fetch lỗi) -> null, không ném lỗi', async () => {
    vi.stubGlobal('fetch', vi.fn(() => Promise.reject(new TypeError('Failed to fetch'))));
    expect(await probeBridge()).toBeNull();
  });

  it('probeBridge: trả health khi bridge sống, và KHÔNG gửi header Authorization', async () => {
    const f = vi.fn(async () => ({ ok: true, json: async () => ({ ok: true, deviceReachable: true, deviceIp: '192.168.1.5' }) }));
    vi.stubGlobal('fetch', f);
    const h = await probeBridge();
    expect(h?.deviceReachable).toBe(true);
    const init = (f.mock.calls[0] as any[])[1];
    expect(init.headers?.Authorization).toBeUndefined();
  });

  it('pullFromBridge: ném lỗi có message của bridge khi ok=false', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: false, status: 500, json: async () => ({ ok: false, error: 'Đọc log từ máy chưa đủ' }) })));
    await expect(pullFromBridge({ from: '2026-12-01' })).rejects.toThrow('Đọc log từ máy chưa đủ');
  });

  it('pullFromBridge: gửi đúng range', async () => {
    const f = vi.fn(async () => ({ ok: true, status: 200, json: async () => ({ ok: true, totalOnDevice: 1, invalid: 0, users: [], logs: [] }) }));
    vi.stubGlobal('fetch', f);
    await pullFromBridge({ from: '2026-12-01', to: '2026-12-07' });
    expect(JSON.parse((f.mock.calls[0] as any[])[1].body)).toEqual({ from: '2026-12-01', to: '2026-12-07' });
  });
});
