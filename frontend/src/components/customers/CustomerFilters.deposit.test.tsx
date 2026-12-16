import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';

vi.mock('@/lib/hooks/useMediaSources', () => ({ useMediaSources: () => ({ sources: [] }) }));
vi.mock('@/lib/hooks/useCustomerStatuses', () => ({ useCustomerStatuses: () => ({ statuses: [] }) }));
vi.mock('@/lib/hooks/useLinkGroups', () => ({ useAllActiveLinkGroups: () => ({ groups: [] }) }));
vi.mock('@/lib/hooks/useRoleColorMap', () => ({ useRoleColorMap: () => ({ getRoleColor: () => undefined }), useRoleColors: () => ({ roleColors: [] }) }));
vi.mock('@/components/utms/UtmFilterSelect', () => ({ UtmFilterSelect: () => <span /> }));

import { CustomerFilters } from './CustomerFilters';

describe('CustomerFilters - lọc Nạp tiền (DEP-FILTER-01)', () => {
  it('chọn "Chưa nạp" -> gửi depositStatus=not_deposited và về trang 1', async () => {
    const onChange = vi.fn();
    render(
      <CustomerFilters filters={{}} salesUsers={[]} marketingUsers={[]} creatorUsers={[]} onFiltersChange={onChange} />,
    );
    const combo = screen.getByLabelText('Lọc khách đã nạp / chưa nạp');
    fireEvent.mouseDown(combo);
    const opt = await screen.findAllByText('Chưa nạp');
    fireEvent.click(opt[opt.length - 1]);
    expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ depositStatus: 'not_deposited', page: 1 }));
  });
});
