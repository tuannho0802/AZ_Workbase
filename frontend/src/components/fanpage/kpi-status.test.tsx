import { describe, expect, it } from 'vitest';
import { render, screen } from '@testing-library/react';
import { LifecycleTag } from './kpi-status';
import { workDaysText } from '@/app/(dashboard)/bao-cao-kpi-fanpage/kpi-format';
import { missingRows } from '@/app/(dashboard)/bao-cao-kpi-fanpage/PagesMissingModal';

describe('Trạng thái vòng đời Page + ngày áp KPI', () => {
  it('1 nhãn ngắn; Hoạt động ẩn mặc định; gợi ý Ngưng hoạt động có dấu ⚠', () => {
    const { rerender, container } = render(<LifecycleTag lc={{ status: 'active' }} />);
    expect(container.textContent).toBe('');
    rerender(<LifecycleTag lc={{ status: 'silent', since: '2026-11-25', suggestInactive: true }} />);
    expect(screen.getByText('Im lặng ⚠')).toBeInTheDocument();
    rerender(<LifecycleTag lc={{ status: 'suspect_hidden', since: '2026-12-08T03:00:00Z' }} />);
    expect(screen.getByText('Nghi bị ẩn')).toBeInTheDocument();
  });
  it('workDaysText', () => {
    expect(workDaysText(undefined)).toBe('T2–T6');
    expect(workDaysText([1, 2, 3, 4, 5, 6])).toBe('T2–T7');
    expect(workDaysText([0, 1, 2, 3, 4, 5, 6])).toBe('Cả tuần');
    expect(workDaysText([1, 3, 5])).toBe('T2, T4, T6');
  });
  it('modal kiểm tra: Page nghi bị ẩn lên đầu', () => {
    const rows = missingRows({
      reference: '2026-12-07',
      total: 3,
      missing: [{ id: 1, name: 'A', lastDate: null, missingDays: 1, category: 'gap', status: 'filling' }],
      suspectHidden: [{ id: 2, name: 'B', since: '2026-12-08T03:00:00Z', checkedAt: '2026-12-08T03:00:00Z' }],
    });
    expect(rows.map((r) => [r.name, r.kind])).toEqual([
      ['B', 'suspect_hidden'],
      ['A', 'gap'],
    ]);
  });
});
