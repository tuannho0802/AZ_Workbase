import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { FollowerFlagTag, pageAgeText } from './FollowerFlagTag';
import type { FanpageFollowerWatch } from '@/lib/api/fanpage-kpi.api';

const base: FanpageFollowerWatch = { fanpageId: 7, pageCreatedDate: '2026-12-04', ageDays: 4, flag: 'spike', from: 0, to: 1600, flaggedAt: null, confirmedAt: null };

describe('FollowerFlagTag', () => {
    it('có cờ -> hiện Nghi ngờ; không cờ -> không hiện', () => {
        const { rerender, container } = render(<FollowerFlagTag watch={base} />);
        expect(screen.getByText('Nghi ngờ')).toBeTruthy();
        rerender(<FollowerFlagTag watch={{ ...base, flag: null }} />);
        expect(container.textContent).toBe('');
        rerender(<FollowerFlagTag />);
        expect(container.textContent).toBe('');
    });
    it('tuổi Page', () => {
        expect(pageAgeText(base)).toBe('Page 4 ngày tuổi (tạo 04/12/2026)');
        expect(pageAgeText({ ageDays: null, pageCreatedDate: null })).toBe('Chưa rõ tuổi Page');
    });
});
