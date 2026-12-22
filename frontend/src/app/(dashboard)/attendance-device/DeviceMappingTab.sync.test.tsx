import { describe, it, expect, vi, beforeEach } from 'vitest';
import { act, render, screen } from '@testing-library/react';
import { App } from 'antd';

/**
 * [AUDIT C-ATT-FE-1] Bấm đúp "Bắt đầu đồng bộ": trước bản sửa, 2 cú bấm trước khi React kịp render lại (isPending của
 * react-query chưa đổi) đều gọi `syncMutation.mutate` -> 2 request POST /zk-device/sync; request thứ 2 bị backend từ chối
 * ("Đang có 1 lượt đồng bộ khác") và hiện lỗi đỏ dù lượt đầu thành công (Local Bridge thì gửi trùng toàn bộ log 2 lần).
 */
const syncMutate = vi.fn();
const localMutate = vi.fn();
const mutation = (mutate = vi.fn()) => ({
    mutate,
    mutateAsync: vi.fn(),
    isPending: false,
});

vi.mock('@/lib/hooks/useZkDevice', () => ({
    useDeviceUsers: () => ({
        data: [],
        isLoading: false,
        isError: false,
        error: null,
    }),
    useMapDeviceUser: () => mutation(),
    useUnmapDeviceUser: () => mutation(),
    useSyncDeviceNow: () => mutation(syncMutate),
    useRematchDeviceLogs: () => mutation(),
    useSyncDeviceLocal: () => mutation(localMutate),
    useZkLocalBridge: () => ({ available: true, health: null, recheck: vi.fn() }),
}));
vi.mock('@/lib/hooks/useUsers', () => ({
    useUsersList: () => ({ users: [] }),
}));
vi.mock('@/lib/hooks/useMyPermissions', () => ({
    useMyPermissions: () => ({ can: () => true }),
}));
vi.mock('@/lib/hooks/useRoleColorMap', () => ({
    useRoleColorMap: () => ({ getRoleColor: () => '#1677ff' }),
    useRoleColors: () => ({ roleColors: [] }),
}));
vi.mock('@/lib/hooks/useIsMobile', () => ({ useIsMobile: () => false }));
vi.mock('@/components/customers/SalesUserSelect', () => ({
    SalesUserSelect: () => null,
}));

import DeviceMappingTab from './DeviceMappingTab';

const renderTab = () =>
    render(
        <App>
            <DeviceMappingTab />
        </App>,
    );

describe('DeviceMappingTab - chống bấm đúp nút đồng bộ', () => {
    beforeEach(() => {
        syncMutate.mockReset();
        localMutate.mockReset();
    });

    it('[C-ATT-FE-1] 2 cú bấm "Bắt đầu đồng bộ" trước khi render lại -> chỉ 1 request đồng bộ', async () => {
        renderTab();
        act(() => {
            screen.getByRole('button', { name: /Đồng bộ ngay/ }).click();
        });
        const start = await screen.findByRole('button', {
            name: /Bắt đầu đồng bộ/,
        });

        // Cả 2 cú bấm nằm trong CÙNG 1 lượt act -> handler thứ 2 chạy với đúng closure cũ (isPending vẫn false).
        act(() => {
            start.click();
            start.click();
        });

        expect(syncMutate).toHaveBeenCalledTimes(1);
    });

    it('[C-ATT-FE-1] lượt trước xong (onSettled) thì đồng bộ lại được', async () => {
        renderTab();
        act(() => {
            screen.getByRole('button', { name: /Đồng bộ ngay/ }).click();
        });
        act(() => {
            screen.getByRole('button', { name: /Bắt đầu đồng bộ/ }).click();
        });
        expect(syncMutate).toHaveBeenCalledTimes(1);
        const opts = syncMutate.mock.calls[0][1] as { onSettled?: () => void };
        act(() => opts.onSettled?.());

        act(() => {
            screen.getByRole('button', { name: /Đồng bộ ngay/ }).click();
        });
        const start = await screen.findByRole('button', {
            name: /Bắt đầu đồng bộ/,
        });
        act(() => {
            start.click();
        });
        expect(syncMutate).toHaveBeenCalledTimes(2);
    });

    it('[C-ATT-FE-1] Đồng bộ Local cũng chỉ chạy 1 lượt khi bấm đúp', async () => {
        renderTab();
        act(() => {
            screen.getByRole('button', { name: /Đồng bộ Local/ }).click();
        });
        const start = await screen.findByRole('button', {
            name: /Bắt đầu đồng bộ/,
        });
        act(() => {
            start.click();
            start.click();
        });
        expect(localMutate).toHaveBeenCalledTimes(1);
        expect(syncMutate).not.toHaveBeenCalled();
    });
});
