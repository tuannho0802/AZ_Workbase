import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

vi.mock('@/lib/hooks/useRoleColorMap', () => ({ useRoleColorMap: () => ({ getRoleColor: () => 'blue' }) }));
import { HistoryUserSelect } from './HistoryUserSelect';

const USERS = [
  { id: 1, name: 'Lê Hoàng Tuấn', role: 'admin' },
  { id: 2, name: 'Lương Yến Thư', role: 'employee' },
  { id: 3, name: 'Nguyễn Thị Kim Ngân', role: 'employee' },
];

describe('Ô chọn người ở Lịch sử Công việc', () => {
  it('gõ không dấu vẫn tìm ra, chọn -> trả về đúng id', () => {
    const onChange = vi.fn();
    render(<HistoryUserSelect users={USERS} onChange={onChange} placeholder="Người thực hiện" ariaLabel="Người thực hiện" />);
    const input = screen.getByRole('combobox');
    fireEvent.mouseDown(input);
    fireEvent.change(input, { target: { value: 'yen thu' } });
    const opts = screen.getAllByRole('option');
    expect(opts).toHaveLength(1);
    expect(opts[0].textContent).toContain('Lương Yến Thư');
    fireEvent.click(screen.getAllByText('Lương Yến Thư').at(-1)!);
    expect(onChange).toHaveBeenCalledWith(2);
  });
});
