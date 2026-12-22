// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

vi.mock('botid/server', () => ({ checkBotId: vi.fn().mockResolvedValue({ isBot: false }) }));

/**
 * [SECURITY-DOS-01] Route trung gian đăng ký: chặn body quá lớn / không phải object TRƯỚC khi forward sang BE.
 */
describe('POST /api/auth/register (SECURITY-DOS-01)', () => {
  const fetchMock = vi.fn();
  beforeEach(() => {
    fetchMock.mockReset();
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ message: 'ok' }), { status: 201 }));
    vi.stubGlobal('fetch', fetchMock);
  });
  afterEach(() => vi.unstubAllGlobals());

  const req = (body: string, headers: Record<string, string> = {}) =>
    new NextRequest('http://localhost/api/auth/register', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': '203.0.113.5', ...headers },
      body,
    });

  it('body > 16KB -> 413, KHÔNG gọi backend', async () => {
    const { POST } = await import('./route');
    const big = JSON.stringify({ name: 'a'.repeat(20 * 1024), email: 'a@b.co', password: 'Password@123' });
    const res = await POST(req(big));
    expect(res.status).toBe(413);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('JSON không phải object (mảng / chuỗi) -> 400, KHÔNG gọi backend', async () => {
    const { POST } = await import('./route');
    expect((await POST(req('[1,2,3]'))).status).toBe(400);
    expect((await POST(req('"x"'))).status).toBe(400);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('form hợp lệ -> forward sang backend kèm x-az-client-ip (hành vi cũ giữ nguyên)', async () => {
    const { POST } = await import('./route');
    const res = await POST(req(JSON.stringify({ name: 'Nguyễn A', email: 'a@b.co', password: 'Password@123' })));
    expect(res.status).toBe(201);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    expect((init.headers as Record<string, string>)['x-az-client-ip']).toBe('203.0.113.5');
  });
});
