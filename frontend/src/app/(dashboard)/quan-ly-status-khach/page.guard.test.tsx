import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { App } from 'antd';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import type { ReactElement } from 'react';

/**
 * B6-06 - route guard: user (zustand) có sẵn ngay khi mount, còn /roles/my-permissions tải SAU. Deps cũ [user, router]
 * không chạy lại khi quyền tải xong -> user thiếu `customer_statuses.view` vẫn ở lại trang (chỉ thấy 403).
 */

const replace = vi.fn();
const router = { replace, push: vi.fn() };
const perm: { keys: Set<string>; isLoading: boolean } = { keys: new Set(), isLoading: false };
const authState = { user: { id: 1, role: 'employee' } };

vi.mock('next/navigation', () => ({ useRouter: () => router }));
vi.mock('@/lib/hooks/useMyPermissions', () => ({
  useMyPermissions: () => ({ can: (k: string) => perm.keys.has(k), isLoading: perm.isLoading }),
}));
vi.mock('@/lib/stores/auth.store', () => ({ useAuthStore: (sel: (s: unknown) => unknown) => sel(authState) }));
vi.mock('@/lib/api/customer-statuses.api', () => ({
  customerStatusesApi: { getAll: vi.fn(async () => []), create: vi.fn(), update: vi.fn(), remove: vi.fn() },
}));

import CustomerStatusesPage from './page';

beforeEach(() => {
  replace.mockClear();
});

describe('Quản lý Status khách - route guard', () => {
  it('đang tải quyền -> tải xong KHÔNG có customer_statuses.view -> điều hướng về /customers', async () => {
    perm.isLoading = true;
    perm.keys = new Set();
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const wrap = (node: ReactElement) => (
      <QueryClientProvider client={qc}>
        <App>{node}</App>
      </QueryClientProvider>
    );
    const { rerender } = render(wrap(<CustomerStatusesPage />));
    expect(replace).not.toHaveBeenCalled();
    perm.isLoading = false;
    rerender(wrap(<CustomerStatusesPage />));
    await waitFor(() => expect(replace).toHaveBeenCalledWith('/customers'));
  });

  it('có quyền xem -> không điều hướng', async () => {
    perm.isLoading = false;
    perm.keys = new Set(['customer_statuses.view']);
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <App>
          <CustomerStatusesPage />
        </App>
      </QueryClientProvider>,
    );
    await new Promise((r) => setTimeout(r, 50));
    expect(replace).not.toHaveBeenCalled();
  });
});
