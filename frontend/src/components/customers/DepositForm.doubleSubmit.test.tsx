import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from 'antd';

const createDepositSpy = vi.fn();
vi.mock('@/lib/api/customers.api', () => ({
  customersApi: { createDeposit: (...args: unknown[]) => createDepositSpy(...args) },
}));

import { DepositForm } from './DepositForm';

describe('DepositForm - bấm đúp (B5)', () => {
  beforeEach(() => {
    createDepositSpy.mockReset();
  });

  it('bấm "Xác nhận nạp tiền" 2 lần liên tiếp khi request đầu chưa xong -> chỉ gửi 1 phiếu nạp', async () => {
    let resolve!: (v: unknown) => void;
    createDepositSpy.mockImplementation(() => new Promise((r) => { resolve = r; }));
    const onSuccess = vi.fn();
    render(
      <App>
        <DepositForm customerId={7} onSuccess={onSuccess} />
      </App>,
    );
    fireEvent.change(screen.getByPlaceholderText('0.00'), { target: { value: '100' } });
    const btn = screen.getByRole('button', { name: /Xác nhận nạp tiền/ });
    fireEvent.click(btn);
    fireEvent.click(btn);
    await waitFor(() => expect(createDepositSpy).toHaveBeenCalled());
    // chờ thêm vài tick cho lượt validate thứ 2 (nếu có) chạy xong
    await new Promise((r) => setTimeout(r, 50));
    expect(createDepositSpy).toHaveBeenCalledTimes(1);
    resolve({ id: 1 });
    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
  });
});
