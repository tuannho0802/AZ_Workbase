import { describe, expect, it, vi } from 'vitest';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { App } from 'antd';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { SettingsBackup } from './SettingsBackup';
import { buildSettingsExport, encodeSettingsCode, type SettingsData } from '@/lib/user-settings/settings-export';

vi.mock('@/lib/api/shared-fonts.api', async (orig) => ({
  ...(await orig<typeof import('@/lib/api/shared-fonts.api')>()),
  sharedFontsApi: { list: vi.fn(async () => []) },
}));

const CUR: SettingsData = { themeMode: 'light', primaryColor: null, fontFamily: 'default', fontSize: null, density: 'comfortable', sidebarTheme: 'dark', sidebarConfig: null };

function setup(onApply = vi.fn(async () => {})) {
  render(
    <QueryClientProvider client={new QueryClient()}>
      <App>
        <SettingsBackup current={CUR} customFonts={[]} userName="Test" visibleNavKeys={['customers']} saving={false} onApply={onApply} />
      </App>
    </QueryClientProvider>,
  );
  const paste = (text: string) => {
    fireEvent.change(screen.getByPlaceholderText('Dán mã cài đặt vào đây'), { target: { value: text } });
    fireEvent.click(screen.getByRole('button', { name: /Đọc mã/ }));
  };
  return { onApply, paste };
}

describe('Cài đặt > Sao lưu (GĐ F)', () => {
  it('mã hỏng -> báo lỗi, không gọi API', () => {
    const { onApply, paste } = setup();
    paste('khong-phai-ma');
    expect(screen.getByText(/không đọc được/)).toBeTruthy();
    expect(onApply).not.toHaveBeenCalled();
  });

  it('nhập lại đúng cài đặt hiện tại -> báo không có thay đổi', () => {
    const { paste } = setup();
    paste(encodeSettingsCode(buildSettingsExport(CUR)));
    expect(screen.getByText(/giống hệt cài đặt hiện tại/)).toBeTruthy();
  });

  it('xem trước + chọn từng phần: bỏ chọn "Giao diện & màu" -> chỉ áp Sidebar; báo mục không có quyền', async () => {
    const { onApply, paste } = setup();
    paste(
      encodeSettingsCode(
        buildSettingsExport({
          ...CUR,
          themeMode: 'dark',
          sidebarTheme: 'light',
          sidebarConfig: { v: 2, order: [], groupsEnabled: false, groups: null, favorites: ['customers', 'phan-quyen'], hidden: [] },
        }),
      ),
    );
    expect(screen.getAllByText('Sau khi nhập').length).toBeGreaterThan(0);
    expect(screen.getByText(/1 mục Sidebar trong file không áp dụng/)).toBeTruthy();
    fireEvent.click(screen.getByRole('checkbox', { name: 'Giao diện & màu' }));
    await act(async () => fireEvent.click(screen.getByRole('button', { name: /Áp dụng 1 phần/ })));
    expect(onApply).toHaveBeenCalledWith({
      sidebarTheme: 'light',
      sidebarConfig: { v: 2, order: [], groupsEnabled: false, groups: null, favorites: ['customers', 'phan-quyen'], hidden: [] },
    });
  });
});
