import { describe, expect, it, vi, beforeEach } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from 'antd';

const replace = vi.fn();
const push = vi.fn();
let search = '';
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace, push }),
  useSearchParams: () => new URLSearchParams(search),
}));
vi.mock('@/lib/stores/auth.store', () => ({
  useAuthStore: (sel: (s: unknown) => unknown) => sel({ user: { id: 1, name: 'Test', role: 'employee' } }),
}));
let perms: string[] = [];
vi.mock('@/lib/hooks/useMyPermissions', () => ({ useMyPermissions: () => ({ can: (k: string) => perms.includes(k), isLoading: false }) }));
vi.mock('@/components/doc-tools/ToolPanel', () => ({ ToolPanel: ({ id }: { id: string }) => <div data-testid="tool-panel">{id}</div> }));

import DocToolsPage from './page';
import { DOC_TOOLS } from '@/lib/doc-tools/tools';

const renderPage = () =>
  render(
    <App>
      <DocToolsPage />
    </App>,
  );

describe('Trang Công cụ tài liệu', () => {
  beforeEach(() => {
    replace.mockClear();
    push.mockClear();
    search = '';
  });

  it('không có quyền document_tools.use -> về Trang chủ, không hiện gì', async () => {
    perms = [];
    const { container } = renderPage();
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/'));
    expect(container.textContent).toBe('');
  });

  it('có quyền: hiện cam kết "file không rời khỏi máy" + đủ thẻ công cụ; bấm thẻ -> mở ?tool=', async () => {
    perms = ['document_tools.use'];
    renderPage();
    expect(screen.getByText('File của bạn không rời khỏi máy')).toBeTruthy();
    for (const t of DOC_TOOLS) expect(screen.getByRole('button', { name: t.title })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Gộp PDF' }));
    expect(push).toHaveBeenCalledWith('/cong-cu-tai-lieu?tool=gop-pdf', { scroll: true });
    fireEvent.keyDown(screen.getByRole('button', { name: 'Nhận dạng chữ (OCR)' }), { key: 'Enter' });
    expect(push).toHaveBeenLastCalledWith('/cong-cu-tai-lieu?tool=ocr', { scroll: true });
    expect(replace).not.toHaveBeenCalled();
  });

  it('?tool= hợp lệ -> mở đúng công cụ, có nút quay lại; ?tool= lạ -> về danh sách', () => {
    perms = ['document_tools.use'];
    search = 'tool=pdf-sang-word';
    const { unmount } = renderPage();
    expect(screen.getByTestId('tool-panel').textContent).toBe('pdf-sang-word');
    expect(screen.getByText('Thử nghiệm')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: /Tất cả công cụ/ }));
    expect(push).toHaveBeenCalledWith('/cong-cu-tai-lieu');
    unmount();
    search = 'tool=khong-ton-tai';
    renderPage();
    expect(screen.queryByTestId('tool-panel')).toBeNull();
    expect(screen.getByRole('button', { name: 'Gộp PDF' })).toBeTruthy();
  });
});
