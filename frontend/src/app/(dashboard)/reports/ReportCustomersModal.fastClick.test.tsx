import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';

/**
 * B6-04 - Mini Table khách của trang Báo cáo: timer debounce ô tìm kiếm chạy NGAY khi mở modal (searchInput = '') và
 * 300ms sau gọi setPage(1) dù người dùng không gõ gì -> mở modal (data có sẵn trong cache) rồi bấm trang 2 trong vòng
 * 300ms thì bảng tự nhảy về trang 1. Debounce chỉ được reset trang khi từ khoá THỰC SỰ đổi.
 */

const listSpy = vi.fn();
vi.mock('@/lib/hooks/useReports', () => ({
  useReportCustomerDetail: () => ({ data: undefined, isLoading: false, isError: false }),
  useReportCustomerList: (q: unknown, enabled: boolean) => {
    listSpy(q, enabled);
    const rows = Array.from({ length: 10 }, (_, i) => ({
      id: i + 1, name: `Khách ${i + 1}`, phone: null, email: null, source: 'Facebook', status: 'pending',
      inputDate: '2026-09-25', createdAt: '2026-09-25T03:00:00.000Z', closedDate: null,
      salesUser: null, marketingUser: null, createdBy: null,
    }));
    return { data: { data: rows, total: 30, page: 1, limit: 10, totalPages: 3 }, isLoading: false, isFetching: false, isError: false };
  },
}));
vi.mock('@/lib/hooks/useCustomerStatuses', () => ({ useCustomerStatuses: () => ({ statuses: [] }) }));
vi.mock('@/lib/hooks/useMediaSources', () => ({ useMediaSources: () => ({ sources: [] }) }));
vi.mock('@/components/customers/SourceTag', () => ({ SourceTag: ({ source }: { source?: string }) => <span>{source}</span> }));
vi.mock('@/components/customers/StatusTag', () => ({ StatusTag: ({ code }: { code?: string }) => <span>{code}</span> }));

import ReportCustomersModal from './ReportCustomersModal';

const query = { period: 'week' as const, anchor: '2026-09-27' };
const lastPage = () => (listSpy.mock.calls.at(-1)![0] as { page: number; search?: string }).page;
const wait = (ms: number) => act(() => new Promise((r) => setTimeout(r, ms)));

describe('ReportCustomersModal - phân trang không bị debounce tìm kiếm ghi đè', () => {
  it('mở modal rồi bấm trang 2 ngay (< 300ms) -> vẫn ở trang 2 sau khi hết thời gian debounce', async () => {
    listSpy.mockClear();
    render(<ReportCustomersModal drill={{ metric: 'total' }} onClose={vi.fn()} query={query} context="customers" />);
    fireEvent.click(screen.getByTitle('2'));
    expect(lastPage()).toBe(2);
    await wait(450);
    expect(lastPage()).toBe(2);
  });

  it('gõ từ khoá ở trang 2 -> hết debounce thì về trang 1 với từ khoá mới', async () => {
    listSpy.mockClear();
    render(<ReportCustomersModal drill={{ metric: 'total' }} onClose={vi.fn()} query={query} context="customers" />);
    await wait(350);
    fireEvent.click(screen.getByTitle('2'));
    expect(lastPage()).toBe(2);
    fireEvent.change(screen.getByPlaceholderText(/Tìm/), { target: { value: 'abc' } });
    await wait(450);
    const q = listSpy.mock.calls.at(-1)![0] as { page: number; search?: string };
    expect(q.search).toBe('abc');
    expect(q.page).toBe(1);
  });
});
