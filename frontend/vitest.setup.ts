import '@testing-library/jest-dom/vitest';
import { configure } from '@testing-library/react';

// ⚠️ `waitFor` / `findBy*` mặc định chỉ chờ 1 GIÂY. Runner CI (2 nhân) chạy song song ~166 file test nên có lúc 1 file
// bị chậm hơn nhiều so với chạy riêng -> test bất đồng bộ (react-query tải trang, cập nhật state qua setTimeout 0) fail
// oan dù logic đúng (vd usePeriodicTasksInfinite I2, CI 01/12/2026). Nâng giới hạn chờ lên 5 giây: test đúng vẫn xong
// ngay khi điều kiện thoả (không chậm đi), chỉ không bị đánh trượt khi máy CI quá tải.
configure({ asyncUtilTimeout: 5000 });

// ⚠️ Polyfill `window.matchMedia` - jsdom KHÔNG cài sẵn hàm này, nhưng Ant
// Design (`useBreakpoint()` trong Grid, dùng ngầm bởi `Table`/`Row`/`Col`...)
// gọi thẳng `window.matchMedia()` ngay khi mount, ném
// "TypeError: window.matchMedia is not a function" và crash MỌI test render
// component có dùng antd. Polyfill tối giản (không cần logic responsive thật
// trong môi trường test) - mirror cách jsdom-testing-mocks/nwsapi thường làm.
if (typeof window !== 'undefined' && !window.matchMedia) {
    window.matchMedia = (query: string) => ({
        matches: false,
        media: query,
        onchange: null,
        addListener: () => { },
        removeListener: () => { },
        addEventListener: () => { },
        removeEventListener: () => { },
        dispatchEvent: () => false,
    }) as unknown as MediaQueryList;
}

// ⚠️ Polyfill `ResizeObserver` - jsdom KHÔNG cài sẵn, nhưng bất kỳ overlay nào
// của Ant Design canh vị trí theo kích thước phần tử neo (Popover/Popconfirm/
// Tooltip khi thực sự mở, Select dropdown...) đều dùng `@rc-component/resize-
// observer` ngầm bên trong, ném "ResizeObserver is not defined" và crash test
// ngay khi overlay đó mount - không riêng gì component gọi trực tiếp.
if (typeof window !== 'undefined' && !window.ResizeObserver) {
    class ResizeObserverPolyfill {
        observe() { }
        unobserve() { }
        disconnect() { }
    }
    window.ResizeObserver = ResizeObserverPolyfill as unknown as typeof ResizeObserver;
}