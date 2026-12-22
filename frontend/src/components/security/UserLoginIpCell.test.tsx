import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App } from 'antd';
import { UserLoginIpCell } from './UserLoginIpCell';
import { securityApi } from '@/lib/api/security.api';

vi.mock('@/lib/api/security.api', () => ({ securityApi: { addIpBlacklist: vi.fn() } }));
vi.mock('./IpWithFlag', () => ({ IpWithFlag: ({ ip }: { ip: string }) => <span>{ip}</span> }));

const at = (minAgo: number) => new Date(Date.now() - minAgo * 60_000).toISOString();
const wrap = (ui: React.ReactNode) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <App>{ui}</App>
    </QueryClientProvider>,
  );

describe('UserLoginIpCell (USERS-IP-01)', () => {
  beforeEach(() => vi.clearAllMocks());

  it('tài khoản chưa đăng nhập thành công: hiện lần thử (lý do) + IP đăng ký', () => {
    wrap(
      <UserLoginIpCell
        email="david.perez5357@outlook.com"
        loginIps={{
          lastLogin: null,
          lastAttempt: { ip: '45.12.1.9', at: at(5), outcome: 'denied', ipKind: 'public' },
          register: { ip: '45.12.1.8', at: at(60), ipKind: 'public' },
        }}
      />,
    );
    expect(screen.getByText('Chưa đăng nhập thành công')).toBeTruthy();
    expect(screen.getByText('45.12.1.9')).toBeTruthy();
    expect(screen.getByText(/bị từ chối \(chờ duyệt/)).toBeTruthy();
    expect(screen.getByText('45.12.1.8')).toBeTruthy();
  });

  it('đăng nhập thành công cùng IP với lần thử -> không lặp dòng; IP nội bộ không có nút Chặn', () => {
    wrap(
      <UserLoginIpCell
        loginIps={{
          lastLogin: { ip: '10.0.0.5', at: at(1), ipKind: 'private' },
          lastAttempt: { ip: '10.0.0.5', at: at(1), outcome: 'success', ipKind: 'private' },
          register: null,
        }}
      />,
    );
    expect(screen.getAllByText('10.0.0.5')).toHaveLength(1);
    expect(screen.queryByText('Chặn')).toBeNull();
  });

  it('bấm Chặn -> xác nhận -> chặn vĩnh viễn IP kèm lý do có email tài khoản', async () => {
    (securityApi.addIpBlacklist as ReturnType<typeof vi.fn>).mockResolvedValue({ success: true });
    wrap(<UserLoginIpCell email="spam@x.com" loginIps={{ lastLogin: { ip: '203.0.113.7', at: at(2), ipKind: 'public' }, lastAttempt: null, register: null }} />);
    fireEvent.click(screen.getByTestId('block-ip-203.0.113.7'));
    fireEvent.click(await screen.findByRole('button', { name: 'Chặn' }));
    await waitFor(() =>
      expect(securityApi.addIpBlacklist).toHaveBeenCalledWith('203.0.113.7', 'Chặn từ trang Nhân viên - tài khoản spam@x.com', null),
    );
  });

  it('không có dữ liệu (người xem không đủ quyền) -> không render gì', () => {
    const { container } = wrap(<UserLoginIpCell loginIps={undefined} />);
    expect(container.querySelector('[data-testid="user-login-ip-cell"]')).toBeNull();
  });

  it('USERS-IP-03: chưa có dữ liệu IP nào -> "Chưa xác nhận IP"', () => {
    wrap(<UserLoginIpCell loginIps={{ lastLogin: null, lastAttempt: null, register: null }} />);
    expect(screen.getByText('Chưa xác nhận IP')).toBeTruthy();
  });
});
