import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { App } from 'antd';
import StorageImgPage from './page';

const updateLimitMutateAsync = vi.fn();

vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));
vi.mock('@/lib/hooks/useMyPermissions', () => ({
  useMyPermissions: () => ({ can: () => true, isLoading: false }),
}));
vi.mock('@/lib/hooks/useCachedImage', () => ({
  useCachedImage: () => null,
  buildImageCacheKey: (b: string, k: string) => `${b}/${k}`,
}));
vi.mock('@/lib/hooks/useStorage', () => ({
  useStorageUsage: () => ({
    usage: {
      cache: {
        computedAt: '2026-12-22T00:00:00.000Z',
        totalUsedBytes: 0,
        buckets: {
          avatars: { usedBytes: 0, objectCount: 0 },
          'leave-attachments': { usedBytes: 0, objectCount: 0 },
          'media-library': { usedBytes: 0, objectCount: 0 },
        },
      },
      softLimitGb: 50,
    },
    isLoading: false,
    isError: false,
    refetch: vi.fn(),
  }),
  useUpdateStorageLimit: () => ({ mutateAsync: updateLimitMutateAsync, isPending: false }),
  useRefreshStorageUsage: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useStorageMedia: () => ({
    items: [],
    mutable: false,
    isLoading: false,
    hasNextPage: false,
    fetchNextPage: vi.fn(),
    isFetchingNextPage: false,
  }),
  useDeleteMedia: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useBulkDeleteMedia: () => ({ mutateAsync: vi.fn(), isPending: false }),
  useUploadMediaLibraryImage: () => ({ mutateAsync: vi.fn(), isPending: false }),
}));

describe('StorageImgPage - hạn mức mềm', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    updateLimitMutateAsync.mockResolvedValue({ softLimitGb: 3 });
  });

  it('[BUG-FIX S7] gõ số lẻ (2.5) rồi Lưu -> gửi số NGUYÊN (BE @IsInt sẽ trả 400 nếu gửi 2.5)', async () => {
    const { container } = render(
      <App>
        <StorageImgPage />
      </App>,
    );
    fireEvent.click(screen.getByText('Đổi hạn mức mềm'));
    const input = await screen.findByRole('spinbutton');
    fireEvent.change(input, { target: { value: '2.5' } });
    const saveBtn = container.querySelector('.anticon-check')!.closest('button')!;
    fireEvent.click(saveBtn);
    await waitFor(() => expect(updateLimitMutateAsync).toHaveBeenCalledTimes(1));
    const sent = updateLimitMutateAsync.mock.calls[0][0];
    expect(Number.isInteger(sent)).toBe(true);
    expect(sent).toBeGreaterThanOrEqual(1);
  });
});
