import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
vi.mock('@/lib/hooks/useRoleColorMap', () => ({ useRoleColorMap: () => ({ getRoleColor: () => 'blue' }) }));

import { PersonCell, TaskLink } from './TaskHistoryCells';

describe('Lịch sử Công việc - ô Công việc / người', () => {
  it('tên Công việc là link mở đúng Task (cơ chế ?focus= của trang Công việc định kỳ)', () => {
    render(<TaskLink task={{ id: 42, title: 'TASK NGÀY 4/12/2026', deletedAt: null }} />);
    expect(screen.getByRole('link', { name: /TASK NGÀY 4\/12\/2026/ }).getAttribute('href')).toBe('/cong-viec-dinh-ky?focus=42');
  });
  it('Task đã xoá -> không có link, có nhãn "Đã xoá"', () => {
    render(<TaskLink task={{ id: 7, title: 'Cũ', deletedAt: '2026-12-01' }} />);
    expect(screen.queryByRole('link')).toBeNull();
    expect(screen.getByText('Đã xoá')).toBeTruthy();
  });
  it('người: tên + vai trò + nhãn phụ; không có -> gạch ngang', () => {
    const { rerender } = render(<PersonCell person={{ name: 'Lương Yến Thư', role: 'employee' }} hint="Chính người phụ trách" />);
    expect(screen.getByText('Lương Yến Thư')).toBeTruthy();
    expect(screen.getByText('Employee')).toBeTruthy();
    expect(screen.getByText('Chính người phụ trách')).toBeTruthy();
    rerender(<PersonCell person={null} />);
    expect(screen.getByText('—')).toBeTruthy();
  });
});
