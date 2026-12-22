import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { App } from 'antd';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { UtmManagersModal } from './UtmManagersModal';

/**
 * B6-07 - Gỡ Quản lý phụ UTM liên tiếp 2 người khi request đầu chưa xong -> chỉ 1 request; nút người còn lại bị khoá,
 * nút người đang gỡ giữ loading (trước đây loading nhảy sang người sau, nút người trước bấm lại được = gỡ trùng).
 */

vi.mock('@/components/customers/SalesUserSelect', () => ({ SalesUserSelect: () => null }));
vi.mock('@/lib/api/users.api', () => ({ usersApi: { getAllForSelect: vi.fn(async () => []) } }));

const managers = {
  utmId: 7,
  utmName: 'UTM X',
  primaryManager: { id: 9, name: 'Chính', email: 'c@x', role: 'marketing' },
  secondaryManagers: [
    { id: 21, name: 'Phụ A', email: 'a@x', role: 'marketing', addedAt: '' },
    { id: 22, name: 'Phụ B', email: 'b@x', role: 'marketing', addedAt: '' },
  ],
  canEdit: true,
};
const removeManager = vi.fn();
vi.mock('@/lib/api/utms.api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api/utms.api')>()),
  utmsApi: {
    getManagers: vi.fn(async () => managers),
    removeManager: (...a: unknown[]) => removeManager(...a),
    addManager: vi.fn(),
    transferPrimary: vi.fn(),
  },
}));

const settle = () => act(() => new Promise((r) => setTimeout(r, 30)));
const clickableOk = () =>
  screen
    .queryAllByText('Gỡ')
    .map((el) => el.closest('button') as HTMLButtonElement)
    .filter((b) => b && !b.disabled && b.closest('.ant-popconfirm') && !b.closest('[class*="-leave"]'));
const trashOf = (name: string) => {
  let el: HTMLElement | null = screen.getByText(name);
  while (el && !el.querySelector('button')) el = el.parentElement;
  return el?.querySelector('button') as HTMLButtonElement;
};
const confirmRemove = async (name: string) => {
  fireEvent.click(trashOf(name));
  await settle();
  clickableOk().forEach((b) => fireEvent.click(b));
  await settle();
};

beforeEach(() => {
  removeManager.mockReset();
});

describe('UtmManagersModal - gỡ liên tiếp khi request trước chưa xong', () => {
  it('gỡ A (đang chờ) rồi gỡ B -> chỉ 1 request, nút B bị khoá, nút A vẫn loading', async () => {
    removeManager.mockReturnValue(new Promise(() => {}));
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <App>
          <UtmManagersModal open onClose={() => {}} utmId={7} utmName="UTM X" />
        </App>
      </QueryClientProvider>,
    );
    await screen.findByText('Phụ A');
    await confirmRemove('Phụ A');
    expect(removeManager).toHaveBeenCalledTimes(1);
    await confirmRemove('Phụ B');
    expect(removeManager).toHaveBeenCalledTimes(1);
    expect(removeManager).toHaveBeenCalledWith(7, 21);
    expect(trashOf('Phụ B').disabled).toBe(true);
    await waitFor(() => expect(trashOf('Phụ A').className).toContain('ant-btn-loading'));
  });
});
