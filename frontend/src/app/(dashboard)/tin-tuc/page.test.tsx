import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from 'antd';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';

const replace = vi.fn();
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace, push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(''),
}));
vi.mock('@/lib/stores/auth.store', () => ({
  useAuthStore: (sel: (s: unknown) => unknown) => sel({ user: { id: 1, name: 'Test', role: 'employee' } }),
}));
let perms: string[] = [];
vi.mock('@/lib/hooks/useMyPermissions', () => ({ useMyPermissions: () => ({ can: (k: string) => perms.includes(k), isLoading: false }) }));

const api = vi.hoisted(() => ({
  list: vi.fn(),
  calendar: vi.fn(),
  status: vi.fn(),
  sync: vi.fn(),
}));
vi.mock('@/lib/api/market-news.api', () => ({ marketNewsApi: api }));

import MarketNewsPage from './page';

const renderPage = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <App>
        <MarketNewsPage />
      </App>
    </QueryClientProvider>,
  );

describe('Trang Tin tức thị trường', () => {
  beforeEach(() => {
    replace.mockClear();
    localStorage.clear();
    api.list.mockResolvedValue({
      items: [{ id: 1, title: 'Giá vàng tăng', link: 'https://vn.investing.com/news/a-1', imageUrl: null, author: 'Investing.com', categories: ['commodities'], publishedAt: new Date().toISOString() }],
      total: 1, page: 1, limit: 20, categories: [{ code: 'commodities', label: 'Hàng hoá' }],
    });
    api.calendar.mockResolvedValue({ from: '', to: '', events: [] });
    api.status.mockResolvedValue({ news: { last: null, lastSuccess: { status: 'success', startedAt: new Date().toISOString(), finishedAt: null, affected: 3, message: null } }, calendar: { last: null, lastSuccess: null } });
    api.sync.mockReset();
  });

  it('không có quyền xem (vd phòng Media) -> về Trang chủ, không gọi API', async () => {
    perms = [];
    renderPage();
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/'));
    expect(api.list).not.toHaveBeenCalled();
  });

  it('chỉ có quyền xem: hiện tin (link mở tab mới, nhãn danh mục), KHÔNG có nút đồng bộ', async () => {
    perms = ['market_news.view'];
    renderPage();
    const link = await screen.findByRole('link', { name: 'Giá vàng tăng' });
    expect(link.getAttribute('href')).toBe('https://vn.investing.com/news/a-1');
    expect(link.getAttribute('target')).toBe('_blank');
    expect(link.getAttribute('rel')).toContain('noopener');
    expect(screen.getAllByText('Hàng hoá').length).toBeGreaterThan(0);
    expect(screen.queryByRole('button', { name: /Đồng bộ ngay/ })).toBeNull();
  });

  it('có quyền đồng bộ (mặc định Admin): bấm "Đồng bộ ngay" -> gọi API và báo kết quả', async () => {
    perms = ['market_news.view', 'market_news.sync'];
    api.sync.mockResolvedValue({ news: { status: 'success', affected: 4, errors: [] }, calendar: { status: 'success', affected: 90, errors: [] } });
    renderPage();
    const btn = await screen.findByRole('button', { name: /Đồng bộ ngay/ });
    await act(async () => fireEvent.click(btn));
    await waitFor(() => expect(api.sync).toHaveBeenCalledTimes(1));
    expect(await screen.findByText('Tin tức: +4 bài mới · Lịch kinh tế: 90 sự kiện')).toBeTruthy();
  });

  it('nhớ lựa chọn lần trước (localStorage theo user): đổi danh mục tin -> lưu, mở lại vẫn giữ', async () => {
    perms = ['market_news.view'];
    const { unmount } = renderPage();
    fireEvent.click(await screen.findByText('Hàng hoá', { selector: '.ant-segmented-item-label' }));
    expect(JSON.parse(localStorage.getItem('azw:market-news:prefs:v1:1')!)).toMatchObject({ newsCategory: 'commodities' });
    unmount();
    api.list.mockClear();
    renderPage();
    await waitFor(() => expect(api.list).toHaveBeenCalledWith(expect.objectContaining({ category: 'commodities' })));
  });
});
