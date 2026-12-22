import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from 'antd';

const post = vi.fn();
vi.mock('@/lib/api/axios-instance', () => ({ default: { post: (...a: unknown[]) => post(...a) } }));

import { ImportExcelModal } from './ImportExcelModal';

const pickFile = (container: HTMLElement) => {
  const input = container.ownerDocument.querySelector('input[type="file"]') as HTMLInputElement;
  const file = new File(['name,phone'], 'khach.xlsx', {
    type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  });
  fireEvent.change(input, { target: { files: [file] } });
};

describe('ImportExcelModal - nhập lại sau khi nhập 1 phần (B5-14)', () => {
  beforeEach(() => {
    post.mockReset();
  });

  it('nhập thành công 1 phần (có dòng lỗi) -> nút "Nhập dữ liệu" bị khoá, không nhập trùng được lần 2', async () => {
    post.mockResolvedValue({
      data: { successCount: 8, skipCount: 2, errors: [{ row: 3, name: 'A', phone: '1', reason: 'SĐT sai' }] },
    });
    const onSuccess = vi.fn();
    const { container } = render(
      <App>
        <ImportExcelModal open onClose={vi.fn()} onSuccess={onSuccess} />
      </App>,
    );
    pickFile(container);
    const btn = () => screen.getByRole('button', { name: /Nhập dữ liệu/ });
    await waitFor(() => expect(btn()).not.toBeDisabled());
    fireEvent.click(btn());
    await waitFor(() => expect(onSuccess).toHaveBeenCalledTimes(1));
    await screen.findByText('SĐT sai');
    expect(btn()).toBeDisabled();
    fireEvent.click(btn());
    await act(async () => { await new Promise((r) => setTimeout(r, 20)); });
    expect(post).toHaveBeenCalledTimes(1);
  });
});
