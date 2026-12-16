import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { WithdrawalStatModals } from './WithdrawalStatModals';
import type { Deposit, Withdrawal } from '@/lib/types/customer.types';

const deposit = { id: 1, amount: 1000, depositDate: '2026-12-02', customer: { id: 1, name: 'Khách A' } } as unknown as Deposit;
const withdrawal = { id: 1, amount: 250.5, withdrawalDate: '2026-12-05', customer: { id: 2, name: 'Khách B' } } as unknown as Withdrawal;

const renderModal = (type: 'withdrawal' | 'net', onOpenCustomer?: (id: number) => void) =>
  render(
    <WithdrawalStatModals
      onOpenCustomer={onOpenCustomer}
      type={type}
      onClose={() => {}}
      deposits={[deposit]}
      withdrawals={[withdrawal]}
      loading={false}
      dateRange={null}
      onDateRangeChange={() => {}}
    />,
  );

describe('WithdrawalStatModals', () => {
  it('Modal "Đã rút" chỉ liệt kê phiếu rút', () => {
    renderModal('withdrawal');
    expect(screen.getByText('Khách B')).toBeTruthy();
    expect(screen.queryByText('Khách A')).toBeNull();
  });

  it('Modal "Nạp thực" gộp nạp + rút và tính đúng phần chênh', () => {
    renderModal('net');
    expect(screen.getByText('Khách A')).toBeTruthy();
    expect(screen.getByText('Khách B')).toBeTruthy();
    expect(screen.getByText('$749.50')).toBeTruthy();
  });

  it('CLICK-DRAWER-01: bấm tên khách (nạp hoặc rút) -> mở Drawer đúng khách', () => {
    const open = vi.fn();
    renderModal('net', open);
    fireEvent.click(screen.getByText('Khách A'));
    fireEvent.click(screen.getByText('Khách B'));
    expect(open.mock.calls).toEqual([[1], [2]]);
  });
});
