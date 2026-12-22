import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, act, fireEvent } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App } from 'antd';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { UtmFormModal } from './UtmFormModal';

/**
 * B6-03 - Modal Tạo UTM: Enter trong ô "Tên UTM" submit form trực tiếp (implicit submission), KHÔNG đi qua nút OK nên
 * `confirmLoading` không chặn. Gõ tên rồi nhấn Enter 2 lần (hoặc Enter rồi bấm "Tạo") khi request đầu chưa xong ->
 * trước đây gửi 2 POST /utms (lần 2 dính 409 "trùng tên" hoặc tạo trùng).
 */

const create = vi.fn();
const update = vi.fn();
vi.mock('@/lib/api/utms.api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api/utms.api')>()),
  utmsApi: { create: (...a: unknown[]) => create(...a), update: (...a: unknown[]) => update(...a) },
}));
vi.mock('@/components/common/ColorPickerField', () => ({ ColorPickerField: () => null }));

const renderModal = () => {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <App>
        <UtmFormModal open onClose={() => {}} utm={null} />
      </App>
    </QueryClientProvider>,
  );
};

/**
 * Enter trong ô Tên = "implicit submission" của trình duyệt: form chỉ có 1 ô chặn implicit submission (input text; radio
 * KHÔNG tính theo chuẩn HTML) -> trình duyệt submit form. user-event đếm cả radio nên không mô phỏng -> bắn submit trực tiếp.
 */
const pressEnterIn = (input: HTMLElement) => {
  fireEvent.keyDown(input, { key: 'Enter', code: 'Enter' });
  fireEvent.submit(input.closest('form') as HTMLFormElement);
};

const settle = () => act(() => new Promise((r) => setTimeout(r, 30)));

beforeEach(() => {
  create.mockReset();
  update.mockReset();
});

describe('UtmFormModal - chống gửi trùng', () => {
  it('nhấn Enter 2 lần trong ô Tên khi request đầu chưa xong -> chỉ 1 request tạo', async () => {
    create.mockReturnValue(new Promise(() => {})); // mạng chậm
    const user = userEvent.setup();
    renderModal();
    const input = await screen.findByPlaceholderText('Ví dụ: D_T01_BOT_AP');
    await user.type(input, 'UTM_A');
    pressEnterIn(input);
    await settle();
    pressEnterIn(input);
    await settle();
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('Enter rồi bấm "Tạo" khi request đầu chưa xong -> chỉ 1 request tạo', async () => {
    create.mockReturnValue(new Promise(() => {}));
    const user = userEvent.setup();
    renderModal();
    const input = await screen.findByPlaceholderText('Ví dụ: D_T01_BOT_AP');
    await user.type(input, 'UTM_B');
    pressEnterIn(input);
    await settle();
    await user.click(screen.getByText('Tạo').closest('button') as HTMLButtonElement);
    await settle();
    expect(create).toHaveBeenCalledTimes(1);
  });

  it('request lỗi -> được gửi lại (khoá chống trùng được mở ra sau khi xong)', async () => {
    create.mockRejectedValueOnce(new Error('network')).mockReturnValue(new Promise(() => {}));
    const user = userEvent.setup();
    renderModal();
    const input = await screen.findByPlaceholderText('Ví dụ: D_T01_BOT_AP');
    await user.type(input, 'UTM_C');
    pressEnterIn(input);
    await settle();
    await settle();
    pressEnterIn(input);
    await settle();
    expect(create).toHaveBeenCalledTimes(2);
  });
});
