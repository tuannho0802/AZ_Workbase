import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, cleanup, act } from '@testing-library/react';
import { App } from 'antd';
import { UserSessionsModal } from './UserSessionsModal';
import { sessionsApi, type SessionView } from '@/lib/api/sessions.api';

// Rà soát A4: đóng modal "Thiết bị" của A rồi mở ngay cho B -> danh sách của A về muộn không được hiện dưới tên B.
vi.mock('@/lib/api/sessions.api', () => ({
  sessionsApi: { listOfUser: vi.fn(), revokeOfUser: vi.fn(), revokeAllOfUser: vi.fn() },
}));
vi.mock('@/components/security/IpWithFlag', () => ({ IpWithFlag: ({ ip }: { ip: string }) => <span>{ip}</span> }));

const api = sessionsApi as unknown as Record<string, ReturnType<typeof vi.fn>>;

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}

const session = (id: string, device: string): SessionView =>
  ({ id, device, ip: '1.2.3.4', isCurrent: false, lastActiveAgoSeconds: 1, createdAgoSeconds: 1 }) as unknown as SessionView;

const ui = (user: { id: number; name: string } | null) => (
  <App>
    <UserSessionsModal user={user} onClose={() => {}} />
  </App>
);

beforeEach(() => vi.clearAllMocks());
afterEach(() => cleanup());

describe('UserSessionsModal - đổi nhân viên nhanh', () => {
  it('danh sách của A về SAU khi đã chuyển sang B -> chỉ hiện thiết bị của B', async () => {
    const a = deferred<{ user: { id: number; name: string }; sessions: SessionView[] }>();
    const b = deferred<{ user: { id: number; name: string }; sessions: SessionView[] }>();
    api.listOfUser.mockImplementation((id: number) => (id === 2 ? a.promise : b.promise));
    const userA = { id: 2, name: 'A' };
    const userB = { id: 3, name: 'B' };
    const { rerender } = render(ui(userA));
    rerender(ui(null)); // đóng
    rerender(ui(userB)); // mở cho B
    await waitFor(() => expect(api.listOfUser).toHaveBeenCalledWith(3));
    await act(async () => b.resolve({ user: userB, sessions: [session('sb', 'Máy của B')] }));
    await screen.findByText('Máy của B');
    await act(async () => a.resolve({ user: userA, sessions: [session('sa', 'Máy của A')] }));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText('Máy của A')).toBeNull();
    expect(screen.getByText('Máy của B')).toBeInTheDocument();
  });

  it('danh sách của A về SAU khi đã đóng rồi mở cho B (B còn đang tải) -> không hiện thiết bị của A', async () => {
    const a = deferred<{ user: { id: number; name: string }; sessions: SessionView[] }>();
    api.listOfUser.mockImplementation((id: number) => (id === 2 ? a.promise : new Promise(() => {})));
    const { rerender } = render(ui({ id: 2, name: 'A' }));
    rerender(ui(null));
    rerender(ui({ id: 3, name: 'B' }));
    await act(async () => a.resolve({ user: { id: 2, name: 'A' }, sessions: [session('sa', 'Máy của A')] }));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText('Máy của A')).toBeNull();
  });
});
