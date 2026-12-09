import { useCallback, useSyncExternalStore } from 'react';

/** Cách xem danh sách Fanpage: bảng phẳng (có cột Team) hoặc gom theo Team (Collapse). */
export type FanpageListView = 'table' | 'team';

export const FANPAGE_LIST_VIEW_KEY = 'azw:fanpage:list-view';

const listeners = new Set<() => void>();

const read = (): FanpageListView => {
    try {
        return window.localStorage.getItem(FANPAGE_LIST_VIEW_KEY) === 'team' ? 'team' : 'table';
    } catch {
        return 'table';
    }
};

const subscribe = (cb: () => void) => {
    listeners.add(cb);
    // Đồng bộ giữa các tab trình duyệt.
    const onStorage = (e: StorageEvent) => {
        if (e.key === FANPAGE_LIST_VIEW_KEY) cb();
    };
    window.addEventListener('storage', onStorage);
    return () => {
        listeners.delete(cb);
        window.removeEventListener('storage', onStorage);
    };
};

/**
 * Cách xem danh sách Fanpage gần nhất của người dùng (localStorage). Dùng `useSyncExternalStore` để SSR luôn ra
 * 'table' rồi mới áp giá trị đã lưu ở client (không lệch hydration, không setState trong effect).
 */
export function useFanpageListView(): [FanpageListView, (v: FanpageListView) => void] {
    const view = useSyncExternalStore(subscribe, read, () => 'table' as FanpageListView);
    const setView = useCallback((v: FanpageListView) => {
        try {
            window.localStorage.setItem(FANPAGE_LIST_VIEW_KEY, v);
        } catch {
            // Trình duyệt chặn storage: vẫn đổi được trong phiên này nhờ notify bên dưới (đọc lại sẽ về mặc định).
        }
        listeners.forEach((l) => l());
    }, []);
    return [view, setView];
}
