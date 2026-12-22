import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from '@testing-library/react';
import { App } from 'antd';

/**
 * B6-05 - Kỳ mặc định của trang Báo cáo (Tuần chứa "hôm nay") được tính 1 LẦN lúc module được import (hằng số
 * DEFAULT_QUERY). SPA mở qua đêm / chunk đã tải từ hôm trước -> vào /reports hôm sau vẫn xem tuần (của) ngày cũ,
 * vd tải lúc 23:00 Chủ Nhật thì sáng Thứ Hai mở Báo cáo vẫn ra tuần trước. Phải tính "hôm nay" lúc trang mount.
 */

// Giờ hệ thống lúc module được import: Chủ Nhật 2026-12-20 (giờ địa phương).
vi.hoisted(() => {
  vi.setSystemTime(new Date(2026, 11, 20, 23, 0, 0));
});

const seen: Array<{ anchor?: string; period: string }> = [];
vi.mock('next/dynamic', () => ({
  default: () =>
    function Tab(props: { query: { anchor?: string; period: string } }) {
      seen.push(props.query);
      return null;
    },
}));
vi.mock('next/navigation', () => ({ useRouter: () => ({ replace: vi.fn(), push: vi.fn() }) }));
vi.mock('@/lib/hooks/useMyPermissions', () => ({ useMyPermissions: () => ({ can: () => true, isLoading: false }) }));
vi.mock('./CustomerReportTab', () => ({ default: () => null }));
vi.mock('./QualityReportTab', () => ({ default: () => null }));

import ReportsPage from './page';

afterEach(() => {
  vi.useRealTimers();
});

describe('Trang Báo cáo - kỳ mặc định', () => {
  it('mount vào ngày hôm sau -> anchor là ngày mount, không phải ngày module được import', () => {
    vi.setSystemTime(new Date(2026, 11, 21, 8, 0, 0)); // Thứ Hai 2026-12-21, 8:00
    render(
      <App>
        <ReportsPage />
      </App>,
    );
    expect(seen.at(-1)).toMatchObject({ period: 'week', anchor: '2026-12-21' });
  });
});
