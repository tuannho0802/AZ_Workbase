import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup, act } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App } from 'antd';

// Rà soát A4: gõ nhanh ô tìm kiếm / đổi bộ lọc ở Nhật ký hệ thống (debounce, về trang 1, phản hồi sai thứ tự).
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));
vi.mock('@/lib/stores/auth.store', () => {
  const state = { user: { id: 1, name: 'Admin', role: 'admin' } };
  return { useAuthStore: Object.assign(() => state, { getState: () => state }) };
});
vi.mock('@/lib/api/audit.api', () => ({
  auditApi: { getLogs: vi.fn(), getActions: vi.fn(async () => []), getSettings: vi.fn(async () => ({ enabled: false, retentionDays: 90 })) },
}));
vi.mock('@/lib/hooks/useMyPermissions', () => ({
  useMyPermissions: () => ({ can: (k: string) => k === 'audit.view', isLoading: false }),
}));
vi.mock('@/lib/hooks/useCanEditIpCountry', () => ({ useCanEditIpCountry: () => false }));
vi.mock('@/lib/hooks/useRoleColorMap', () => ({ useRoleColorMap: () => ({ getRoleColor: () => 'blue' }) }));
vi.mock('@/components/security/IpWithFlag', () => ({ IpWithFlag: () => null }));
vi.mock('@/components/security/IpTrackingTab', () => ({ IpTrackingTab: () => null }));
vi.mock('@/components/system/RetentionSettingsPanel', () => ({ RetentionSettingsPanel: () => null }));
vi.mock('@/components/audit/CleanupRangesModal', () => ({ CleanupRangesModal: () => null }));
vi.mock('@/components/audit/LazyAuditDiff', () => ({ LazyAuditDiff: () => null }));
vi.mock('@/components/customers/SalesUserSelect', () => ({ SalesUserSelect: () => null }));
// Thay khối tuần bằng bản tối giản: hiện các tuần + trang hiện tại + nút sang trang 2.
vi.mock('@/components/common/WeeklyLazySection', () => ({
  WeeklyLazySection: ({ weeks, pagination }: {
    weeks: { weekStart: string }[];
    pagination: { current: number; pageSize: number; onChange: (p: number, ps: number) => void };
  }) => (
    <div data-testid="weeks">
      {weeks.map((w) => <span key={w.weekStart}>{`tuần ${w.weekStart}`}</span>)}
      <span data-testid="page">{pagination.current}</span>
      <button type="button" onClick={() => pagination.onChange(2, pagination.pageSize)}>sang trang 2</button>
    </div>
  ),
}));

import AuditLogsPage from './page';
import { auditApi } from '@/lib/api/audit.api';

const getLogs = auditApi.getLogs as unknown as ReturnType<typeof vi.fn>;

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((r) => { resolve = r; });
  return { promise, resolve };
}

const resp = (weekStart: string) => ({ data: [], weeks: [{ weekStart, count: 1 }], total: 1, totalWeeks: 10 });

const renderPage = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <App>
        <AuditLogsPage />
      </App>
    </QueryClientProvider>,
  );

const searchInput = () => screen.getByPlaceholderText('Tìm tên khách hàng...');

beforeEach(() => {
  vi.clearAllMocks();
  getLogs.mockResolvedValue(resp('2026-12-14'));
});
afterEach(() => cleanup());

describe('AuditLogsPage - thao tác nhanh với bộ lọc', () => {
  it('gõ nhanh 5 ký tự -> chỉ 1 request tìm kiếm (debounce), mang đúng chuỗi cuối', async () => {
    renderPage();
    await waitFor(() => expect(getLogs).toHaveBeenCalledTimes(1));
    for (const v of ['n', 'ng', 'ngu', 'nguy', 'nguyen']) fireEvent.change(searchInput(), { target: { value: v } });
    await waitFor(() => expect(getLogs).toHaveBeenCalledTimes(2), { timeout: 3000 });
    await new Promise((r) => setTimeout(r, 700));
    expect(getLogs).toHaveBeenCalledTimes(2);
    expect(getLogs.mock.calls[1][0]).toMatchObject({ customerSearch: 'nguyen', page: 1 });
  });

  it('đang ở trang 2, đổi ô tìm kiếm -> request mới hỏi trang 1', async () => {
    renderPage();
    await screen.findByText('tuần 2026-12-14');
    fireEvent.click(screen.getByText('sang trang 2'));
    await waitFor(() => expect(getLogs.mock.calls.at(-1)?.[0]).toMatchObject({ page: 2 }));
    fireEvent.change(searchInput(), { target: { value: 'abc' } });
    await waitFor(
      () => expect(getLogs.mock.calls.some(([f]) => f.customerSearch === 'abc')).toBe(true),
      { timeout: 3000 },
    );
    const withSearch = getLogs.mock.calls.filter(([f]) => f.customerSearch === 'abc');
    expect(withSearch.every(([f]) => f.page === 1)).toBe(true);
    expect(screen.getByTestId('page').textContent).toBe('1');
  });

  it('kết quả CŨ về sau kết quả MỚI -> giữ kết quả MỚI', async () => {
    const first = deferred<ReturnType<typeof resp>>();
    const second = deferred<ReturnType<typeof resp>>();
    getLogs.mockReturnValueOnce(first.promise).mockReturnValueOnce(second.promise);
    renderPage();
    await waitFor(() => expect(getLogs).toHaveBeenCalledTimes(1));
    fireEvent.change(searchInput(), { target: { value: 'moi' } });
    await waitFor(() => expect(getLogs).toHaveBeenCalledTimes(2), { timeout: 3000 });
    await act(async () => second.resolve(resp('2026-12-07')));
    await screen.findByText('tuần 2026-12-07');
    await act(async () => first.resolve(resp('2020-01-06')));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText('tuần 2020-01-06')).toBeNull();
    expect(screen.getByText('tuần 2026-12-07')).toBeInTheDocument();
  });

  it('bấm "Đặt lại" -> request cuối cùng dùng bộ lọc ĐÃ XOÁ (không mang chuỗi tìm kiếm cũ)', async () => {
    renderPage();
    await waitFor(() => expect(getLogs).toHaveBeenCalledTimes(1));
    fireEvent.change(searchInput(), { target: { value: 'cu' } });
    await waitFor(() => expect(getLogs.mock.calls.some(([f]) => f.customerSearch === 'cu')).toBe(true), { timeout: 3000 });
    const reset = document.querySelector('.anticon-reload')?.closest('button') as HTMLButtonElement;
    fireEvent.click(reset);
    await new Promise((r) => setTimeout(r, 900));
    expect(getLogs.mock.calls.at(-1)?.[0].customerSearch).toBeUndefined();
  });
});
