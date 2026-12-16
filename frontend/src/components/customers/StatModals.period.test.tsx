import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { App } from 'antd';

vi.mock('./StatusTag', () => ({ StatusTag: ({ code }: { code: string }) => <span>{code}</span> }));

import { StatModals } from './StatModals';

const cust = (id: number) => ({ id, name: `KH ${id}`, phone: '09', status: 'closed', createdAt: '2026-12-02T03:00:00Z' }) as any;

const base = {
  todayVisible: false,
  onTodayClose: vi.fn(),
  todayLoading: false,
  statusVisible: false,
  onStatusClose: vi.fn(),
  statusLoading: false,
  depositVisible: false,
  onDepositClose: vi.fn(),
  depositLoading: false,
  depositDateRange: null,
  onDepositDateRangeChange: vi.fn(),
};

describe('StatModals - theo kỳ thống kê (STATS-SYNC-01)', () => {
  it('Modal Khách mới: tiêu đề + số theo kỳ, báo khi danh sách bị cắt', () => {
    render(
      <App>
        <StatModals
          {...base}
          todayVisible
          periodLabel="tháng 12/2026"
          periodRange="01/12/2026 → 31/12/2026"
          todayData={{ todayList: [cust(1), cust(2)], historyList: [], todayTotal: 1200 }}
        />
      </App>,
    );
    expect(screen.getByText('Khách mới (tháng 12/2026)')).toBeTruthy();
    expect(screen.getByText('📅 Nhập trong kỳ 01/12/2026 → 31/12/2026 (1200 khách)')).toBeTruthy();
    expect(screen.getByText(/Đang hiện 2 khách mới nhất/)).toBeTruthy();
    expect(screen.getByText('🕐 Nhập trước kỳ (50 gần nhất)')).toBeTruthy();
  });

  it('Modal Chốt: tab "Đã chốt trong kỳ" / "Nhập trong kỳ, chưa chốt" dùng tổng thật', () => {
    render(
      <App>
        <StatModals
          {...base}
          statusVisible
          periodLabel="tháng 12/2026"
          periodRange="01/12/2026 → 31/12/2026"
          statusData={{ closed: [cust(1)], notClosed: [cust(2)], closedTotal: 1, notClosedTotal: 34 }}
        />
      </App>,
    );
    expect(screen.getByText('Thống kê chốt khách (tháng 12/2026)')).toBeTruthy();
    expect(screen.getByText('Đã chốt trong kỳ (1)')).toBeTruthy();
    expect(screen.getByText('Nhập trong kỳ, chưa chốt (34)')).toBeTruthy();
  });

  it('CLICK-DRAWER-01: bấm tên khách trong Modal Khách mới / Chốt / Tổng nạp -> mở Drawer', () => {
    const open = vi.fn();
    render(
      <App>
        <StatModals
          {...base}
          onOpenCustomer={open}
          todayVisible
          statusVisible
          depositVisible
          todayData={{ todayList: [cust(11)], historyList: [], todayTotal: 1 }}
          statusData={{ closed: [cust(12)], notClosed: [] }}
          depositData={[{ id: 5, amount: 100, depositDate: '2026-12-03', customer: { id: 13, name: 'KH nạp' } } as any]}
        />
      </App>,
    );
    fireEvent.click(screen.getByText('KH 11'));
    fireEvent.click(screen.getByText('KH 12'));
    fireEvent.click(screen.getByText('KH nạp'));
    expect(open.mock.calls).toEqual([[11], [12], [13]]);
  });
});
