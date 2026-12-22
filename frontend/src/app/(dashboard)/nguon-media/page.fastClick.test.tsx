import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor, act } from '@testing-library/react';
import { App } from 'antd';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactElement } from 'react';

/**
 * B6-01 / B6-06 - thao tác nhanh ở trang "Quản lý nguồn khách hàng":
 *  - bấm "Khoá" 2 lần liền khi request đầu chưa xong -> chỉ được gửi 1 request;
 *  - xác nhận Xoá rồi (mạng chậm) bấm Xoá lần nữa -> không được gửi DELETE thứ 2;
 *  - quyền tải XONG sau khi trang đã mount (user có sẵn) -> vẫn phải điều hướng khi thiếu quyền xem.
 */

const replace = vi.fn();
const perm: { keys: Set<string>; isLoading: boolean } = { keys: new Set(), isLoading: false };

// Router ổn định như Next thật (cùng 1 instance qua các lần render).
const router = { replace, push: vi.fn() };
vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('@/lib/hooks/useMyPermissions', () => ({
  useMyPermissions: () => ({ can: (k: string) => perm.keys.has(k), isLoading: perm.isLoading }),
}));
// State ỔN ĐỊNH như zustand thật (cùng 1 reference `user` qua các lần render).
const authState = { user: { id: 1, role: 'admin' } };
vi.mock('@/lib/stores/auth.store', () => ({
  useAuthStore: (sel: (s: unknown) => unknown) => sel(authState),
}));

const sources = [
  { id: 1, name: 'Zalo', color: '#1677ff', isLocked: false, sortOrder: 0, createdAt: '', updatedAt: '' },
  { id: 2, name: 'Facebook', color: '#1677ff', isLocked: false, sortOrder: 1, createdAt: '', updatedAt: '' },
];
const lock = vi.fn();
const remove = vi.fn();
vi.mock('@/lib/api/media-sources.api', () => ({
  mediaSourcesApi: {
    getAll: vi.fn(async () => sources),
    create: vi.fn(),
    update: vi.fn(),
    lock: (...a: unknown[]) => lock(...a),
    unlock: vi.fn(),
    remove: (...a: unknown[]) => remove(...a),
  },
}));

import MediaSourcesPage from './page';

const renderPage = (ui: ReactElement) => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  const utils = render(
    <QueryClientProvider client={qc}>
      <App>{ui}</App>
    </QueryClientProvider>,
  );
  return {
    ...utils,
    rerenderPage: (next: ReactElement) =>
      utils.rerender(
        <QueryClientProvider client={qc}>
          <App>{next}</App>
        </QueryClientProvider>,
      ),
  };
};

/** Nhường event loop để react-query notify (setTimeout 0) + React render xong giữa 2 cú bấm như người dùng thật. */
// Query theo role trong jsdom + antd cssinjs rất chậm (getComputedStyle mỗi phần tử) -> tìm nút theo text.
const buttonsByText = (text: string) =>
  screen.queryAllByText(text).map((el) => el.closest('button') as HTMLButtonElement).filter(Boolean);
const clickableOk = () =>
  buttonsByText('OK').filter((b) => !b.disabled && !b.closest('[class*="-leave"]'));

const settle = () => act(() => new Promise((r) => setTimeout(r, 30)));

beforeEach(() => {
  replace.mockClear();
  lock.mockReset();
  remove.mockReset();
  perm.keys = new Set(['media_sources.view', 'media_sources.manage', 'media_sources.delete']);
  perm.isLoading = false;
});

describe('Quản lý nguồn - thao tác nhanh', () => {
  it('bấm "Khoá" 2 lần khi request đầu chưa xong -> chỉ 1 request lock', async () => {
    lock.mockReturnValue(new Promise(() => {})); // treo: mạng chậm
    renderPage(<MediaSourcesPage />);
    const btn = (await screen.findAllByText('Khoá'), buttonsByText('Khoá'))[0];
    fireEvent.click(btn);
    await settle();
    fireEvent.click(buttonsByText('Khoá')[0]);
    await settle();
    expect(lock).toHaveBeenCalledTimes(1);
  });

  it('đang khoá nguồn A thì nút Khoá của nguồn B cũng bị khoá (tránh mất callback/toast của A)', async () => {
    lock.mockReturnValue(new Promise(() => {}));
    renderPage(<MediaSourcesPage />);
    const btns = (await screen.findAllByText('Khoá'), buttonsByText('Khoá'));
    fireEvent.click(btns[0]);
    await settle();
    fireEvent.click(buttonsByText('Khoá')[1]);
    await settle();
    expect(lock).toHaveBeenCalledTimes(1);
    expect(lock).toHaveBeenCalledWith(1);
  });

  it('đã xác nhận Xoá (đang chờ BE) -> bấm Xoá + xác nhận lần nữa không gửi DELETE thứ 2', async () => {
    remove.mockReturnValue(new Promise(() => {}));
    renderPage(<MediaSourcesPage />);
    const delBtn = (await screen.findAllByText('Xoá'), buttonsByText('Xoá'))[0];
    fireEvent.click(delBtn);
    await waitFor(() => expect(clickableOk()).toHaveLength(1));
    fireEvent.click(clickableOk()[0]);
    await settle();
    expect(remove).toHaveBeenCalledTimes(1);

    fireEvent.click(buttonsByText('Xoá')[0]);
    await settle();
    // Chỉ bấm được nút OK của popconfirm ĐANG MỞ (popup đang đóng có `pointer-events: none` ở trình duyệt thật).
    clickableOk().forEach((b) => fireEvent.click(b));
    await settle();
    expect(remove).toHaveBeenCalledTimes(1);
  });
});

describe('Quản lý nguồn - route guard khi quyền tải xong SAU khi mount', () => {
  it('đang tải quyền -> tải xong KHÔNG có media_sources.view -> điều hướng về /customers', async () => {
    perm.isLoading = true;
    perm.keys = new Set();
    const { rerenderPage } = renderPage(<MediaSourcesPage />);
    expect(replace).not.toHaveBeenCalled();
    perm.isLoading = false;
    rerenderPage(<MediaSourcesPage />);
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/customers'));
  });
});
