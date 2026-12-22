import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { App } from 'antd';
import { LoginIpWhitelistSection } from './LoginIpWhitelistSection';
import { securityApi } from '@/lib/api/security.api';

vi.mock('@/lib/api/security.api', () => ({
  securityApi: { getIpWhitelist: vi.fn(), updateIpWhitelistNote: vi.fn(), addIpWhitelist: vi.fn(), removeIpWhitelist: vi.fn() },
}));
vi.mock('@/components/security/IpWithFlag', () => ({ IpWithFlag: ({ ip }: { ip: string }) => <span>{ip}</span> }));

const renderIt = () =>
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <App>
        <LoginIpWhitelistSection />
      </App>
    </QueryClientProvider>,
  );

describe('LoginIpWhitelistSection - sửa ghi chú (IPWL-NOTE-01)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    (securityApi.getIpWhitelist as ReturnType<typeof vi.fn>).mockResolvedValue({
      items: [{ id: 1, ip: '14.224.168.80', note: 'Từ tab IP bị khoá (email thử: a@b.com)', createdByName: 'Admin', createdAgoSeconds: 5 }],
      myIp: '14.224.168.80',
    });
    (securityApi.updateIpWhitelistNote as ReturnType<typeof vi.fn>).mockResolvedValue({ success: true });
  });

  it('bấm vào ghi chú -> sửa -> Enter: gọi API với ghi chú mới', async () => {
    renderIt();
    const cell = await screen.findByTestId('whitelist-note-14.224.168.80');
    fireEvent.click(cell); // bấm vào chữ ghi chú là vào chế độ sửa
    const textarea = await waitFor(() => {
      const t = document.querySelector('textarea');
      if (!t) throw new Error('chưa vào chế độ sửa');
      return t as HTMLTextAreaElement;
    });
    expect(textarea.value).toBe('Từ tab IP bị khoá (email thử: a@b.com)');
    fireEvent.change(textarea, { target: { value: 'Văn phòng HCM' } });
    fireEvent.keyDown(textarea, { key: 'Enter', keyCode: 13 });
    fireEvent.keyUp(textarea, { key: 'Enter', keyCode: 13 });
    await waitFor(() => expect(securityApi.updateIpWhitelistNote).toHaveBeenCalledWith('14.224.168.80', 'Văn phòng HCM'));
  });

  it('không đổi gì -> không gọi API', async () => {
    renderIt();
    const cell = await screen.findByTestId('whitelist-note-14.224.168.80');
    fireEvent.click(cell);
    const textarea = await waitFor(() => {
      const t = document.querySelector('textarea');
      if (!t) throw new Error('chưa vào chế độ sửa');
      return t as HTMLTextAreaElement;
    });
    fireEvent.keyDown(textarea, { key: 'Enter', keyCode: 13 });
    fireEvent.keyUp(textarea, { key: 'Enter', keyCode: 13 });
    await new Promise((r) => setTimeout(r, 50));
    expect(securityApi.updateIpWhitelistNote).not.toHaveBeenCalled();
  });
});
