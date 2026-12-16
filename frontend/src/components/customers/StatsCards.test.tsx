import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { StatsCards } from './StatsCards';
import type { CustomerStats } from '@/lib/types/customer.types';

const stats = (o: Partial<CustomerStats> = {}): CustomerStats => ({
  totalCustomers: 10, newToday: 1, closedTotal: 2, pendingTotal: 3, potentialTotal: 4,
  totalDepositAmount: 1000, totalWithdrawalAmount: 400, netDepositAmount: 600, ...o,
});

describe('StatsCards - Đã rút / Nạp thực', () => {
  it('hiện đủ 3 chỉ số tiền', () => {
    render(<StatsCards stats={stats()} loading={false} />);
    expect(screen.getByText('$1,000.00')).toBeTruthy();
    expect(screen.getByTestId('stat-withdrawal').textContent).toContain('$400.00');
    expect(screen.getByTestId('stat-net-deposit').textContent).toContain('$600.00');
  });

  it('Nạp thực ÂM hiển thị số âm', () => {
    render(<StatsCards stats={stats({ netDepositAmount: -250.5 })} loading={false} />);
    expect(screen.getByTestId('stat-net-deposit').textContent).toContain('-$250.50');
  });

  it('BE cũ chưa trả 2 field -> 0, không vỡ', () => {
    render(
      <StatsCards
        stats={stats({ totalWithdrawalAmount: undefined, netDepositAmount: undefined })}
        loading={false}
      />,
    );
    expect(screen.getByTestId('stat-withdrawal').textContent).toContain('$0.00');
  });

  it('hideFinance (tab:withdrawals bị ẩn) -> ẩn 2 thẻ mới nhưng giữ Tổng nạp', () => {
    render(<StatsCards stats={stats()} loading={false} hideFinance />);
    expect(screen.queryByTestId('stat-withdrawal')).toBeNull();
    expect(screen.queryByTestId('stat-net-deposit')).toBeNull();
    expect(screen.getByText('$1,000.00')).toBeTruthy();
  });

  it('hideDeposit (tab:deposits bị ẩn) -> ẩn cả 2 thẻ mới, không lộ số tiền', () => {
    render(<StatsCards stats={stats()} loading={false} hideDeposit />);
    expect(screen.queryByTestId('stat-withdrawal')).toBeNull();
    expect(screen.queryByTestId('stat-net-deposit')).toBeNull();
  });

  it('3 thẻ tiền ghi đúng kỳ đang xem', () => {
    render(<StatsCards stats={stats()} loading={false} periodLabel="tháng 12/2026" />);
    expect(screen.getByText('Tổng nạp (tháng 12/2026, USD)')).toBeTruthy();
    expect(screen.getByText('Đã rút (tháng 12/2026, USD)')).toBeTruthy();
    expect(screen.getByText('Nạp thực (tháng 12/2026, USD)')).toBeTruthy();
  });

  it('bấm thẻ Đã rút / Nạp thực -> mở đúng Modal', () => {
    const onCardClick = vi.fn();
    render(<StatsCards stats={stats()} loading={false} onCardClick={onCardClick} />);
    fireEvent.click(screen.getByTestId('stat-withdrawal'));
    fireEvent.click(screen.getByTestId('stat-net-deposit'));
    expect(onCardClick.mock.calls).toEqual([['withdrawal'], ['net']]);
  });

  // ── STATS-SYNC-01: mọi thẻ theo cùng 1 kỳ (mặc định tháng hiện tại, trọn tháng) ──
  it('STATS-SYNC-01: Khách mới / Chốt thành công lấy số của KỲ, tiêu đề + dòng khoảng ngày ở từng thẻ', () => {
    render(
      <StatsCards
        stats={stats({ newToday: 26, closedTotal: 124 })}
        loading={false}
        periodLabel="tháng 12/2026"
        periodRange="01/12/2026 → 31/12/2026"
        periodNew={35}
        periodClosed={0}
      />,
    );
    expect(screen.getByText('Khách mới (tháng 12/2026)')).toBeTruthy();
    expect(screen.getByText('Chốt thành công (tháng 12/2026)')).toBeTruthy();
    expect(screen.getByTestId('stat-new').textContent).toContain('35');
    expect(screen.getByTestId('stat-closed').textContent).toContain('0');
    expect(screen.getByTestId('stat-closed').textContent).not.toContain('124');
    // 5 thẻ theo kỳ (Khách mới, Chốt, Tổng nạp, Đã rút, Nạp thực) đều ghi khoảng ngày; Tổng khách ghi "Toàn bộ thời gian".
    expect(screen.getAllByText('01/12/2026 → 31/12/2026')).toHaveLength(5);
    expect(screen.getByTestId('stat-total-caption').textContent).toBe('Toàn bộ thời gian');
  });

  it('STATS-SYNC-01: bấm Khách mới / Chốt thành công -> mở Modal tương ứng', () => {
    const onCardClick = vi.fn();
    render(<StatsCards stats={stats()} loading={false} onCardClick={onCardClick} periodNew={1} periodClosed={1} />);
    fireEvent.click(screen.getByTestId('stat-new'));
    fireEvent.click(screen.getByTestId('stat-closed'));
    expect(onCardClick.mock.calls).toEqual([['today'], ['status']]);
  });

  it('không truyền số theo kỳ -> giữ nhãn cũ "Khách mới hôm nay" (tương thích)', () => {
    render(<StatsCards stats={stats()} loading={false} />);
    expect(screen.getByText('Khách mới hôm nay')).toBeTruthy();
    expect(screen.queryByTestId('stat-total-caption')).toBeNull();
  });
});
