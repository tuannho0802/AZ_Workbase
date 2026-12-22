# Next.js Frontend Development Skill - AZWorkbase

## Skill Purpose
Guide development of Next.js frontend for AZWorkbase project with focus on Ant Design components, TypeScript best practices, state management, and performance optimization.

## When to Use This Skill
- Creating Next.js pages, components, or layouts
- Implementing UI with Ant Design
- Managing state with Zustand
- Calling backend APIs
- Implementing authentication flow
- Building forms with validation

## Core Principles

### 1. Project Structure

> ⚠️ **Block dưới đây ĐÃ CẬP NHẬT (22/12/2026, đối chiếu commit `2d6f74e`) khớp code thật** — bản 2026-09-08
> trước đó đã thiếu rất nhiều route/thư mục thêm sau (fanpage, công việc định kỳ, thông báo, cài đặt, công cụ tài
> liệu...). Bản gốc nữa là scaffold lúc khởi tạo dự án (route `deposits/` riêng, `Header.tsx`/`Sidebar.tsx`/
> `CustomerTable.tsx` mẫu, hook `useAuth.ts` riêng) — KHÔNG khớp thực tế: dự án dùng route tiếng Việt trong
> `(dashboard)/`, auth nằm trong `stores/auth.store.ts` + `hooks/useMyPermissions.ts`, deposit UI nằm trong
> `components/customers/DepositForm.tsx`, `CustomerDepositTable.tsx`. Danh sách dưới lấy từ `ls`/`find frontend/src`
> — nếu lệch khi đọc lại, tin `find`/`ls` thật, không tin bảng này.

```
frontend/
├── public/                        # logo, favicon, sw.js (Service Worker thông báo đẩy)...
├── scripts/                       # script phụ trợ build/kiểm tra
├── src/
│   ├── proxy.ts                   # Route protection (cookie cờ `azw-session`) — Next.js 16 đổi tên từ middleware.ts
│   ├── instrumentation.ts, instrumentation-client.ts, sentry.server.config.ts   # Sentry (PLAN_HARDENING P5)
│   ├── test-utils/viewport.ts     # setViewport()/VIEWPORTS cho test mobile (PLAN_MOBILE_SIDEBAR)
│   ├── app/                       # Next.js 16 App Router
│   │   ├── layout.tsx, globals.css, error.tsx, global-error.tsx, not-found.tsx, manifest.ts,
│   │   │   robots.ts (chặn mọi bot, 2d6f74e), favicon.ico, apple-icon.png, logo.png
│   │   ├── api/auth/register/      # Next.js Route Handler phụ trợ (BotID + chuyển tiếp IP), KHÔNG phải backend NestJS
│   │   ├── (auth)/
│   │   │   ├── login/
│   │   │   ├── register/           # Đăng ký tài khoản mới (chờ Admin duyệt)
│   │   │   ├── account-status/     # Trạng thái chờ duyệt
│   │   │   └── change-password-required/  # Buộc đổi mật khẩu (P6)
│   │   └── (dashboard)/            # Route thật dùng tên tiếng Việt cho URL, KHÔNG dùng tên tiếng Anh:
│   │       ├── layout.tsx          # Sidebar (Sider desktop / Drawer mobile) + Header + Auth guard (dùng nav-config.tsx)
│   │       ├── page.tsx, error.tsx # Trang chủ (lưới thẻ chức năng), error boundary của dashboard
│   │       ├── customers/          # Khách hàng (gồm deposit/withdrawal) + customers/reports/invalid-data
│   │       ├── chia-data/  trash-can/  nguon-media/  nhom-lien-ket/  nhom-toi-quan-ly/
│   │       ├── quan-ly-status-khach/  quan-ly-utm/  quan-ly-phu-trach/  reports/
│   │       ├── fanpage/  bao-cao-kpi-fanpage/            # Fanpage + báo cáo KPI (bot)
│   │       ├── cong-viec-dinh-ky/  lich-su-cong-viec/  hieu-suat-cong-viec/  quan-ly-trang-thai-cong-viec/
│   │       ├── nghi-phep/  duyet-phep/  quan-ly-loai-phep/  attendance-device/
│   │       ├── thong-bao/ (gui/, da-gui/)  tin-tuc/  huong-dan/[[...slug]]  cai-dat/  profile/
│   │       ├── cong-cu-tai-lieu/   # Công cụ tài liệu (2d6f74e) — xem mục 15
│   │       └── users/  phong-ban/  vi-tri/  phan-quyen/  audit-logs/  security-activity/  system-health/  storage-img/
│   ├── components/
│   │   ├── common/                 # AntdAppProvider (App.useApp + showMessage), PageHeader, ResponsiveTable,
│   │   │                           #   MobileRecordList, BulkActionBar, CommandPalette, ThemedTag, AvatarUpload...
│   │   ├── customers/               # ⭐ Nhiều nhất — CustomerForm, CustomerFilters, CustomerDetailDrawer + các tab,
│   │   │                            #   DepositForm/CustomerDepositTable, WithdrawalForm/CustomerWithdrawalTable,
│   │   │                            #   BulkAssignModal, ImportExcelModal, ExportCustomersModal, CustomerCells...
│   │   ├── doc-tools/               # Công cụ tài liệu: ToolGrid, ToolPanel, FilePicker, JobBar, tools/*Tool.tsx (2d6f74e)
│   │   ├── periodic-tasks/  fanpage/  leave-requests/  notifications/  guides/  utms/  link-groups/
│   │   ├── audit/  security/  sessions/  system/  user-settings/  users/  market-news/
│   │   └── providers/AppThemeProvider.tsx   # ConfigProvider (vi_VN + theme theo cài đặt người dùng)
│   └── lib/
│       ├── nav-config.tsx          # ⭐ Cấu hình sidebar/menu (key, path, permission) — có nav-config.test.tsx
│       ├── api/                    # 1 file / module BE (*.api.ts) + axios-instance.ts, ref-cache-version.ts, index.ts
│       ├── auth/                   # proactive-refresh, shared-refresh (1 tab refresh cho mọi tab), token-expiry,
│       │                           #   logout-redirect (đăng xuất xong mới rời trang, 2d6f74e)
│       ├── hooks/                  # React Query hooks (useCustomers, usePeriodicTasks, useFanpages...) + useMyPermissions,
│       │                           #   useIsMobile, useDebounce, useSidebarBadgeCounts...
│       ├── stores/                 # Zustand: auth.store.ts, ui-prefs.store.ts, command-palette.store.ts,
│       │                           #   notification-ui.store.ts — KHÔNG có ui.store.ts kiểu mục 4 (modal state nằm cục bộ)
│       ├── types/                  # audit, auth, customer, leave-export, leave-stats, notification,
│       │                           #   periodic-task-audit, reports, roles, zk-device (.types.ts) — không đủ mọi module
│       ├── doc-tools/              # Logic Công cụ tài liệu chạy trên trình duyệt (2d6f74e) — xem mục 15
│       ├── periodic-tasks/in-flight-guard.ts   # chống bấm 2 lần (mục 8.2)
│       ├── guides/  user-settings/  notifications/  push/  market-news/  observability/  permissions/  ui/
│       └── utils/                  # hàm thuần theo nghiệp vụ (+ *.test.ts cạnh file)
├── next.config.js                  # header bảo mật + CSP (xem mục 15)
├── vitest.config.mts, vitest.setup.ts
├── eslint.config.mjs, tailwind.config.js, postcss.config.mjs, tsconfig.json
├── AGENTS.md / CLAUDE.md           # cảnh báo Next 16 khác bản cũ — đọc node_modules/next/dist/docs/ trước khi dùng API lạ
└── package.json                    # next 16.4.6, react 19.2.4, antd ^6.3.5, @tanstack/react-query ^5, zustand ^5, vitest
```
> Không có thư mục `src/constants/` (`routes.ts`/`roles.ts`) như bản cũ mô tả — role/permission check
> dùng trực tiếp hook `useMyPermissions()` (`can('resource.action')`) thay vì mảng role tĩnh (xem `PERMISSIONS.md`).

### 2. TypeScript Types (MANDATORY)

> ⚠️ Code mẫu mục 2–6 là **scaffold minh hoạ lúc khởi tạo dự án**, KHÔNG khớp code thật (đối chiếu 22/12/2026):
> không có `lib/types/user.types.ts` (kiểu `User` + role nằm ở `lib/types/auth.types.ts`); `Customer` thật trong
> `lib/types/customer.types.ts` không có `source` enum cứng hay `status` 4 giá trị cố định (nguồn/trạng thái lấy từ danh mục
> Admin cấu hình). Chỉ giữ lại để tham khảo nguyên tắc; viết code mới thì đọc file thật.

**Define types for all data structures:**

```typescript
// lib/types/customer.types.ts
export interface Customer {
  id: number;
  name: string;
  phone: string;
  email?: string;
  source: 'Facebook' | 'TikTok' | 'Google' | 'Instagram' | 'Other';
  campaign?: string;
  salesUser: {
    id: number;
    name: string;
  };
  status: 'closed' | 'pending' | 'potential' | 'lost';
  broker?: string;
  closedDate?: string;
  department: {
    id: number;
    name: string;
  };
  note?: string;
  latestFTD?: number;
  createdAt: string;
  updatedAt: string;
}

export interface CreateCustomerDto {
  name: string;
  phone: string;
  email?: string;
  source: string;
  campaign?: string;
  salesUserId: number;
  status?: string;
  broker?: string;
  closedDate?: string;
  departmentId: number;
  note?: string;
}

export interface CustomerFilters {
  page?: number;
  limit?: number;
  departmentId?: number;
  salesUserId?: number;
  status?: string;
  search?: string;
  dateFrom?: string;
  dateTo?: string;
}

export interface PaginatedResponse<T> {
  data: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

// lib/types/user.types.ts
export type UserRole = 'admin' | 'manager' | 'assistant' | 'employee';

export interface User {
  id: number;
  email: string;
  name: string;
  role: UserRole;
  department?: {
    id: number;
    name: string;
  };
}

export interface AuthResponse {
  accessToken: string;
  refreshToken: string;
  user: User;
}
```

### 3. API Client Setup (CRITICAL)

> ⚠️ File thật `lib/api/axios-instance.ts` khác mẫu dưới: timeout 20s, `withCredentials: true`; refresh **chủ động**
> trước khi gửi (`ensureFreshAccessToken`, `lib/auth/proactive-refresh.ts`) và refresh dùng chung giữa các tab
> (`refreshAccessTokenShared`, `lib/auth/shared-refresh.ts`); 401 của endpoint kiểm tra mật khẩu không bị coi là hết
> phiên; hết phiên gọi `logoutLocal()`; toast lỗi qua `showMessage` của `AntdAppProvider` (không gọi `message` static);
> GET danh mục gắn `?v=` (`ref-cache-version.ts`). Sửa interceptor thì đọc file thật.

**Axios instance with JWT interceptor:**

```typescript
// lib/api/axios-instance.ts
import axios, { AxiosError, InternalAxiosRequestConfig } from 'axios';
import { message } from 'antd';
import { useAuthStore } from '../stores/auth.store';

const axiosInstance = axios.create({
  baseURL: process.env.NEXT_PUBLIC_API_URL || 'http://localhost:3001/api',
  timeout: 30000,
  headers: {
    'Content-Type': 'application/json',
  },
});

// Request interceptor - Add JWT token
axiosInstance.interceptors.request.use(
  (config: InternalAxiosRequestConfig) => {
    const token = useAuthStore.getState().accessToken;
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }
    return config;
  },
  (error) => {
    return Promise.reject(error);
  }
);

// Response interceptor - Handle errors
axiosInstance.interceptors.response.use(
  (response) => response,
  async (error: AxiosError) => {
    const originalRequest = error.config as InternalAxiosRequestConfig & {
      _retry?: boolean;
    };

    // Handle 401 - Token expired
    if (error.response?.status === 401 && !originalRequest._retry) {
      originalRequest._retry = true;

      try {
        const refreshToken = useAuthStore.getState().refreshToken;
        const response = await axios.post(
          `${process.env.NEXT_PUBLIC_API_URL}/auth/refresh`,
          { refreshToken }
        );

        const { accessToken } = response.data;
        useAuthStore.getState().setTokens(accessToken, refreshToken);

        originalRequest.headers.Authorization = `Bearer ${accessToken}`;
        return axiosInstance(originalRequest);
      } catch (refreshError) {
        useAuthStore.getState().logout();
        window.location.href = '/login';
        return Promise.reject(refreshError);
      }
    }

    // Handle other errors
    const errorMessage = error.response?.data?.message || 'Đã có lỗi xảy ra';
    message.error(errorMessage);

    return Promise.reject(error);
  }
);

export default axiosInstance;
```

**API Service Example:**

```typescript
// lib/api/customers.api.ts
import axiosInstance from './axios-instance';
import {
  Customer,
  CreateCustomerDto,
  CustomerFilters,
  PaginatedResponse,
} from '../types/customer.types';

export const customersApi = {
  // Get all customers with filters
  getCustomers: async (
    filters: CustomerFilters
  ): Promise<PaginatedResponse<Customer>> => {
    const response = await axiosInstance.get('/customers', { params: filters });
    return response.data;
  },

  // Get single customer
  getCustomer: async (id: number): Promise<Customer> => {
    const response = await axiosInstance.get(`/customers/${id}`);
    return response.data;
  },

  // Create customer
  createCustomer: async (data: CreateCustomerDto): Promise<Customer> => {
    const response = await axiosInstance.post('/customers', data);
    return response.data;
  },

  // Update customer
  updateCustomer: async (
    id: number,
    data: Partial<CreateCustomerDto>
  ): Promise<Customer> => {
    const response = await axiosInstance.patch(`/customers/${id}`, data);
    return response.data;
  },

  // Delete customer
  deleteCustomer: async (id: number): Promise<void> => {
    await axiosInstance.delete(`/customers/${id}`);
  },

  // Share customer
  shareCustomer: async (
    customerId: number,
    sharedWithUserId: number,
    permission: 'view' | 'edit'
  ): Promise<void> => {
    await axiosInstance.post(`/customers/${customerId}/share`, {
      sharedWithUserId,
      permission,
    });
  },
};
```

### 4. State Management with Zustand

> ⚠️ `auth.store.ts` thật: persist vào **localStorage** (key `auth-storage`), KHÔNG còn ghi token vào cookie (cookie
> dễ vượt trần 4KB, xem chú thích đầu file); `proxy.ts` chỉ đọc cookie cờ nhỏ `azw-session`. `logout()` là **async**
> (gỡ push, `POST /auth/logout`, rồi xoá token/cookie); `logoutLocal()` chỉ xoá phía máy. Nút Đăng xuất phải dùng
> `logoutThenRedirect(logout)` (`lib/auth/logout-redirect.ts`, 2d6f74e): chờ `logout()` xong mới chuyển `/login`, bấm
> lần 2 khi đang đăng xuất bị bỏ qua — gán `window.location.href` ngay sau `logout()` sẽ huỷ trang trước khi token bị
> xoá (lỗi A4-8). Không có `ui.store.ts` như mẫu dưới; các store khác: `ui-prefs.store.ts`, `command-palette.store.ts`,
> `notification-ui.store.ts`.

**Auth Store:**

```typescript
// lib/stores/auth.store.ts
import { create } from 'zustand';
import { persist } from 'zustand/middleware';
import { User } from '../types/user.types';

interface AuthState {
  user: User | null;
  accessToken: string | null;
  refreshToken: string | null;
  isAuthenticated: boolean;
  
  setUser: (user: User) => void;
  setTokens: (accessToken: string, refreshToken: string) => void;
  logout: () => void;
}

export const useAuthStore = create<AuthState>()(
  persist(
    (set) => ({
      user: null,
      accessToken: null,
      refreshToken: null,
      isAuthenticated: false,

      setUser: (user) => set({ user, isAuthenticated: true }),
      
      setTokens: (accessToken, refreshToken) =>
        set({ accessToken, refreshToken, isAuthenticated: true }),

      logout: () =>
        set({
          user: null,
          accessToken: null,
          refreshToken: null,
          isAuthenticated: false,
        }),
    }),
    {
      name: 'auth-storage',
    }
  )
);
```

**UI Store (for modal states, filters, etc.):**

```typescript
// lib/stores/ui.store.ts
import { create } from 'zustand';

interface UIState {
  customerDetailModalOpen: boolean;
  selectedCustomerId: number | null;
  sidebarCollapsed: boolean;

  openCustomerDetailModal: (customerId: number) => void;
  closeCustomerDetailModal: () => void;
  toggleSidebar: () => void;
}

export const useUIStore = create<UIState>((set) => ({
  customerDetailModalOpen: false,
  selectedCustomerId: null,
  sidebarCollapsed: false,

  openCustomerDetailModal: (customerId) =>
    set({ customerDetailModalOpen: true, selectedCustomerId: customerId }),

  closeCustomerDetailModal: () =>
    set({ customerDetailModalOpen: false, selectedCustomerId: null }),

  toggleSidebar: () =>
    set((state) => ({ sidebarCollapsed: !state.sidebarCollapsed })),
}));
```

### 5. Custom Hooks

> ⚠️ Không có `useAuth.ts`: kiểm tra quyền bằng `const { can } = useMyPermissions(); can('customers.edit')`
> (không so `role` cứng). `useCustomers` thật (`lib/hooks/useCustomers.ts`) chỉ là `useQuery` nhận
> `CustomerFilterParams`; mutation khách hàng nằm ở component/hook khác. Mẫu dưới chỉ để tham khảo cấu trúc.

**useAuth Hook:**

```typescript
// lib/hooks/useAuth.ts
import { useAuthStore } from '../stores/auth.store';
import { UserRole } from '../types/user.types';

export const useAuth = () => {
  const { user, isAuthenticated, logout } = useAuthStore();

  const hasRole = (roles: UserRole[]): boolean => {
    if (!user) return false;
    return roles.includes(user.role);
  };

  const isAdmin = (): boolean => user?.role === 'admin';
  const isManager = (): boolean => user?.role === 'manager';
  const isAssistant = (): boolean => user?.role === 'assistant';
  const isEmployee = (): boolean => user?.role === 'employee';

  const canViewAll = (): boolean => {
    return hasRole(['admin', 'manager', 'assistant']);
  };

  const canEditAll = (): boolean => {
    return hasRole(['admin', 'manager', 'assistant']);
  };

  return {
    user,
    isAuthenticated,
    logout,
    hasRole,
    isAdmin,
    isManager,
    isAssistant,
    isEmployee,
    canViewAll,
    canEditAll,
  };
};
```

**useCustomers Hook with React Query:**

```typescript
// lib/hooks/useCustomers.ts
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';
import { message } from 'antd';
import { customersApi } from '../api/customers.api';
import { CustomerFilters, CreateCustomerDto } from '../types/customer.types';

export const useCustomers = (filters: CustomerFilters) => {
  const queryClient = useQueryClient();

  // Fetch customers
  const { data, isLoading, error } = useQuery({
    queryKey: ['customers', filters],
    queryFn: () => customersApi.getCustomers(filters),
    staleTime: 30000, // 30 seconds
  });

  // Create customer
  const createMutation = useMutation({
    mutationFn: (data: CreateCustomerDto) => customersApi.createCustomer(data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['customers'] });
      message.success('Đã thêm khách hàng thành công');
    },
    onError: () => {
      message.error('Không thể thêm khách hàng');
    },
  });

  // Update customer
  const updateMutation = useMutation({
    mutationFn: ({ id, data }: { id: number; data: Partial<CreateCustomerDto> }) =>
      customersApi.updateCustomer(id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['customers'] });
      message.success('Đã cập nhật khách hàng thành công');
    },
    onError: () => {
      message.error('Không thể cập nhật khách hàng');
    },
  });

  // Delete customer
  const deleteMutation = useMutation({
    mutationFn: (id: number) => customersApi.deleteCustomer(id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['customers'] });
      message.success('Đã xóa khách hàng thành công');
    },
    onError: () => {
      message.error('Không thể xóa khách hàng');
    },
  });

  return {
    customers: data?.data || [],
    total: data?.total || 0,
    page: data?.page || 1,
    totalPages: data?.totalPages || 1,
    isLoading,
    error,
    createCustomer: createMutation.mutate,
    updateCustomer: updateMutation.mutate,
    deleteCustomer: deleteMutation.mutate,
    isCreating: createMutation.isPending,
    isUpdating: updateMutation.isPending,
    isDeleting: deleteMutation.isPending,
  };
};
```

### 6. Component Development Patterns

> ⚠️ Không có `components/customers/CustomerTable.tsx`: bảng khách hàng khai cột trực tiếp trong
> `app/(dashboard)/customers/page.tsx` (desktop `Table`, mobile thẻ), ô Sales/Marketing dùng chung ở
> `components/customers/CustomerCells.tsx`. `CustomerFilters.tsx` có thật nhưng props/trường khác mẫu ở cuối mục 8.7.
> Đọc file thật trước khi sửa.

**Customer Table Component:**

```typescript
// components/customers/CustomerTable.tsx
'use client';

import React, { useState } from 'react';
import { Table, Button, Space, Tag, Tooltip } from 'antd';
import { EditOutlined, EyeOutlined, ShareAltOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import { Customer } from '@/lib/types/customer.types';
import { useAuth } from '@/lib/hooks/useAuth';
import { useUIStore } from '@/lib/stores/ui.store';
import dayjs from 'dayjs';

interface CustomerTableProps {
  customers: Customer[];
  total: number;
  page: number;
  pageSize: number;
  loading: boolean;
  onPageChange: (page: number, pageSize: number) => void;
  onEdit: (customer: Customer) => void;
  onShare: (customer: Customer) => void;
}

export const CustomerTable: React.FC<CustomerTableProps> = ({
  customers,
  total,
  page,
  pageSize,
  loading,
  onPageChange,
  onEdit,
  onShare,
}) => {
  const { canEditAll, isEmployee } = useAuth();
  const { openCustomerDetailModal } = useUIStore();

  const columns: ColumnsType<Customer> = [
    {
      title: 'STT',
      key: 'index',
      width: 60,
      fixed: 'left',
      render: (_, __, index) => (page - 1) * pageSize + index + 1,
    },
    {
      title: 'Ngày Nhập',
      dataIndex: 'createdAt',
      key: 'createdAt',
      width: 120,
      sorter: true,
      render: (date: string) => dayjs(date).format('DD/MM/YYYY'),
    },
    {
      title: 'Họ và Tên',
      dataIndex: 'name',
      key: 'name',
      width: 180,
      fixed: 'left',
      ellipsis: true,
      render: (name: string) => (
        <Tooltip title={name}>
          <span className="font-medium">{name}</span>
        </Tooltip>
      ),
    },
    {
      title: 'Số điện thoại',
      dataIndex: 'phone',
      key: 'phone',
      width: 130,
      render: (phone: string) => (
        <a href={`tel:${phone}`} className="text-blue-600">
          {phone}
        </a>
      ),
    },
    {
      title: 'Email',
      dataIndex: 'email',
      key: 'email',
      width: 200,
      ellipsis: true,
      render: (email?: string) => email || '-',
    },
    {
      title: 'Nguồn',
      dataIndex: 'source',
      key: 'source',
      width: 110,
      filters: [
        { text: 'Facebook', value: 'Facebook' },
        { text: 'TikTok', value: 'TikTok' },
        { text: 'Google', value: 'Google' },
        { text: 'Instagram', value: 'Instagram' },
      ],
      render: (source: string) => {
        const colors: Record<string, string> = {
          Facebook: 'blue',
          TikTok: 'magenta',
          Google: 'green',
          Instagram: 'purple',
        };
        return <Tag color={colors[source] || 'default'}>{source}</Tag>;
      },
    },
    {
      title: 'Chiến dịch',
      dataIndex: 'campaign',
      key: 'campaign',
      width: 150,
      ellipsis: true,
      render: (campaign?: string) => campaign || '-',
    },
    {
      title: 'Sales',
      dataIndex: ['salesUser', 'name'],
      key: 'salesUser',
      width: 150,
      ellipsis: true,
    },
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      key: 'status',
      width: 120,
      filters: [
        { text: 'Đã chốt', value: 'closed' },
        { text: 'Chờ xử lý', value: 'pending' },
        { text: 'Tiềm năng', value: 'potential' },
        { text: 'Mất', value: 'lost' },
      ],
      render: (status: string) => {
        const statusConfig: Record<
          string,
          { color: string; text: string }
        > = {
          closed: { color: 'success', text: 'Đã chốt' },
          pending: { color: 'warning', text: 'Chờ xử lý' },
          potential: { color: 'processing', text: 'Tiềm năng' },
          lost: { color: 'error', text: 'Mất' },
        };
        const config = statusConfig[status] || { color: 'default', text: status };
        return <Tag color={config.color}>{config.text}</Tag>;
      },
    },
    {
      title: 'FTD',
      dataIndex: 'latestFTD',
      key: 'latestFTD',
      width: 120,
      align: 'right',
      sorter: true,
      render: (amount?: number) => {
        if (!amount) return '-';
        return (
          <span className="font-semibold text-green-600">
            ${amount.toLocaleString('en-US', { minimumFractionDigits: 2 })}
          </span>
        );
      },
    },
    {
      title: 'Broker',
      dataIndex: 'broker',
      key: 'broker',
      width: 130,
      ellipsis: true,
      render: (broker?: string) => broker || '-',
    },
    {
      title: 'Ngày chốt',
      dataIndex: 'closedDate',
      key: 'closedDate',
      width: 120,
      render: (date?: string) => (date ? dayjs(date).format('DD/MM/YYYY') : '-'),
    },
    {
      title: 'Phòng ban',
      dataIndex: ['department', 'name'],
      key: 'department',
      width: 130,
      ellipsis: true,
    },
    {
      title: 'Ghi chú',
      dataIndex: 'note',
      key: 'note',
      width: 200,
      ellipsis: true,
      render: (note?: string) => {
        if (!note) return '-';
        return (
          <Tooltip title={note}>
            <span className="text-gray-600">{note}</span>
          </Tooltip>
        );
      },
    },
    {
      title: 'Thao tác',
      key: 'action',
      width: 140,
      fixed: 'right',
      render: (_, record) => (
        <Space size="small">
          <Button
            type="link"
            icon={<EyeOutlined />}
            onClick={() => openCustomerDetailModal(record.id)}
          >
            Xem
          </Button>
          {canEditAll() && (
            <>
              <Button
                type="link"
                icon={<EditOutlined />}
                onClick={() => onEdit(record)}
              >
                Sửa
              </Button>
              <Button
                type="link"
                icon={<ShareAltOutlined />}
                onClick={() => onShare(record)}
              >
                Chia sẻ
              </Button>
            </>
          )}
        </Space>
      ),
    },
  ];

  return (
    <Table<Customer>
      columns={columns}
      dataSource={customers}
      rowKey="id"
      loading={loading}
      scroll={{ x: 2000, y: 600 }}
      sticky={{ offsetHeader: 64 }}
      pagination={{
        current: page,
        pageSize: pageSize,
        total: total,
        showSizeChanger: true,
        showTotal: (total) => `Tổng cộng ${total} khách hàng`,
        onChange: onPageChange,
      }}
    />
  );
};
```

### 8. Ant Design Best Practices & Gotchas

#### 8.1. Fixing "Static function can not consume context" (CRITICAL)
Ant Design 6.x (nâng cấp từ 5.x — vẫn đúng nguyên tắc dưới đây) dùng CSS-in-JS engine. Static calls like `message.success()` outside of the component lifecycle can't access the theme context (colors, styles) and will trigger a warning. Use the `<App />` component wrapper at the top level and the `App.useApp()` hook inside components.

**Correct Implementation:**

```typescript
// app/layout.tsx or a dedicated wrapper
import { App } from 'antd';

export default function Layout({ children }) {
  return <App>{children}</App>;
}

// Inside your component
'use client';
import { App, Button } from 'antd';

export function ActionButton() {
  const { message, modal } = App.useApp(); // ✅ This hook provides the context-aware versions
  
  const handleAction = () => {
    message.success('Action completed with proper styling!');
    modal.confirm({ title: 'Are you sure?' });
  };

  return <Button onClick={handleAction}>Click Me</Button>;
}
```

Ở repo, `<App>` được bọc sẵn qua `components/common/AntdAppProvider.tsx` (trong `app/layout.tsx`, bên trong
`AppThemeProvider`). Code KHÔNG phải component (vd interceptor axios) dùng `showMessage` export từ cùng file thay cho
`message` static.

#### 8.2. Preventing Double Submissions (chống bấm 2 lần — CẬP NHẬT 2d6f74e)
Đợt rà soát 2d6f74e sửa hàng loạt lỗi "bấm 2 lần tạo 2 bản ghi" (nhân viên trùng A4-1, phiếu nạp/rút nhân đôi B1-06,
khách trùng B5-01, import trùng B5-14, UTM trùng B6-03, checklist/feedback công việc...). Bài học: **chỉ dùng state
`loading`/`isPending` KHÔNG đủ** — state chỉ đổi ở lần render sau, nên 2 sự kiện trong cùng 1 khung render (bấm đúp,
Enter 2 lần, Enter + click) cùng thấy `false`; phím Enter trong ô nhập (implicit submit của Form) cũng không bị
`loading`/`confirmLoading` của nút chặn. Phải khoá bằng **ref** (đổi đồng bộ), vẫn giữ `loading` để hiện spinner:

```typescript
const [isProcessing, setIsProcessing] = useState(false);
const submittingRef = useRef(false);

const handleSave = async (values: FormValues) => {
  if (submittingRef.current) return; // Guard đồng bộ - không chờ render
  submittingRef.current = true;
  setIsProcessing(true);
  try {
    // Bước kiểm tra phụ (vd kiểm trùng SĐT) cũng phải nằm SAU guard, nếu không lần bấm 2 lọt qua lúc đang chờ mạng.
    await api.saveData(values);
    message.success('Đã lưu');
  } catch (err) {
    // Error handled by interceptor or locally
  } finally {
    submittingRef.current = false;
    setIsProcessing(false);
  }
};

return (
  <Button type="primary" loading={isProcessing} disabled={isProcessing} onClick={() => form.submit()}>
    Lưu
  </Button>
);
```

- Dùng `useMutation`: guard ở đầu `handleFinish` (`if (submittingRef.current || mutation.isPending) return;`) và nhả
  ref ở `onSettled` (mẫu: `components/utms/UtmFormModal.tsx`); reset ref khi mở lại Modal.
- Nhiều thao tác độc lập trên cùng trang (tick từng checklist item...): dùng `useInFlightGuard()` /
  `createInFlightGuard()` ở `lib/periodic-tasks/in-flight-guard.ts` — `tryStart(key)` / `finish(key)` theo từng key
  (mẫu: `TaskChecklistInline.tsx`, `TaskFeedbackModal.tsx`).
- Kết quả trả về muộn của lượt cũ không được ghi đè lượt mới (đổi người/bản ghi nhanh): so id/lượt trước khi `setState`
  (xem `profile/page.tsx`, `CustomerDetailTabs.staleResponse.test.tsx`).
- Mỗi chỗ sửa có test `*.doubleSubmit.test.tsx` / `*.fastClick.test.tsx` cạnh component — viết thêm test tương tự khi
  làm form mới. BE cũng chặn trùng (vd phiếu nạp/rút giống hệt trong 10 giây trả lại phiếu cũ) nhưng FE vẫn phải guard.

#### 8.3. Table Performance (Scrolling & Sticky)
For tables with many columns (like Customers list), always use `scroll={{ x: 'max-content' }}` and `sticky` headers for a better user experience.

```typescript
<Table
  columns={columns}
  dataSource={data}
  scroll={{ x: 1500 }} // Enable horizontal scroll
  sticky={{ offsetHeader: 64 }} // Keep header visible while scrolling
  pagination={{ showSizeChanger: true }}
/>
```

> Cập nhật (WORKFLOW_LOG 2026-12-10): `scroll={{ x: 'max-content' }}` + cột `ellipsis` làm bảng phình theo chuỗi dài
> nhất (antd chuyển `table-layout: fixed`). Bảng mới nên khai `width` cho mọi cột và dùng
> `scroll={{ x: scrollXOf(columns) }}` (`lib/utils/table-scroll.ts`); repo vẫn còn nhiều chỗ `'max-content'` cũ.

#### 8.4. Space Component Deprecation (CRITICAL) — CONFIRMED, đã áp dụng toàn repo
Đã xác nhận với `antd` `6.3.5` hiện tại của repo (`node_modules/antd/es/space/index.d.ts`): `direction` bị
đánh dấu `@deprecated please use 'orientation' instead`. KHÔNG còn ở diện "sắp deprecate" nữa — dùng
`orientation` ngay từ đầu cho mọi `<Space />` mới.
- **BAD:** `<Space direction="vertical" />`
- **GOOD:** `<Space orientation="vertical" />`

(Đã quét sạch toàn bộ `frontend/src` — không còn chỗ nào dùng `direction` trên `<Space />`, xem
`WORKFLOW_LOG.md` mục ngày sửa warning deprecated.)

#### 8.5. Alert Component Deprecation (CRITICAL) — `message` → `title`
Ant Design `6.x` đánh dấu prop `message` của `<Alert />` là `@deprecated please use 'title' instead`
(`node_modules/antd/es/alert/Alert.d.ts`). `description` KHÔNG đổi — chỉ đổi tiêu đề chính.
- **BAD:** `<Alert type="error" message="Không tải được dữ liệu" description="..." />`
- **GOOD:** `<Alert type="error" title="Không tải được dữ liệu" description="..." />`

Lưu ý: đừng nhầm với `description={error.message}` hay `.data?.message` (đọc field `message` từ object lỗi
Axios/API) — đó không phải prop của `<Alert />`, không cần đổi.

> ⚠️ **Cần rà soát lại (22/12/2026, commit 2d6f74e):** câu "đã quét sạch" không còn đúng — vẫn còn `<Alert message=...>`
> ở `components/utms/UtmCustomersModal.tsx`, `components/periodic-tasks/TaskCustomersModal.tsx`,
> `components/customers/BulkStatusModal.tsx`, `components/link-groups/GroupCustomersModal.tsx`,
> `components/system/RetentionSettingsPanel.tsx`, `app/(dashboard)/reports/ReportCustomersModal.tsx`,
> `ReportCustomerDetailModal.tsx` (đã có từ trước 2d6f74e). `lib/antd-deprecations.test.ts` chỉ quét `<Space direction>`,
> chưa quét `<Alert message>`.

#### 8.6. `useForm` warning "Instance created by useForm is not connected to any Form element" (CRITICAL)
Xảy ra khi Modal chứa `<Form>` dùng `destroyOnHidden` (hoặc mặc định `destroyOnClose` ở bản cũ) — `<Form
form={xForm}>` CHỈ thực sự mount vào DOM SAU KHI state `open`/`editing` re-render xong. Nếu hàm mở Modal
gọi `xForm.setFieldsValue(...)` NGAY TRONG CÙNG 1 lần gọi với `setOpen(true)` (hoặc `setEditing(record)`),
lúc `setFieldsValue` chạy thì state update chưa kịp áp dụng (bất đồng bộ) — Modal vẫn đang `open=false`,
`<Form>` chưa tồn tại trong cây DOM → `xForm` "chưa kết nối" → warning này (đã gặp thật ở
`CustomerAssignmentsTab.tsx` và `duyet-phep/page.tsx`).

- **BAD** — set giá trị ngay trong hàm mở Modal:
```typescript
const openEditModal = (record: SomeRecord) => {
  setEditing(record);
  editForm.setFieldsValue({ name: record.name }); // ❌ Form chưa mount lúc này
  setModalOpen(true);
};
```

- **GOOD** — dời `setFieldsValue` sang `useEffect`, chỉ chạy SAU KHI React đã re-render và Modal/Form đã
  mount xong:
```typescript
const openEditModal = (record: SomeRecord) => {
  setEditing(record);
  setModalOpen(true); // hàm mở Modal chỉ còn set state, KHÔNG đụng vào form instance
};

useEffect(() => {
  if (modalOpen && editing) {
    editForm.setFieldsValue({ name: editing.name });
  }
}, [modalOpen, editing, editForm]);
```

Nếu Modal dùng 1 state duy nhất vừa làm "đang mở" vừa làm "record đang sửa" (kiểu `editing: T | null`,
không có `modalOpen` riêng — xem `CustomerAssignmentsTab.tsx`), `useEffect` chỉ cần phụ thuộc `editing`.

#### 8.7. Descriptions — `labelStyle` deprecated + KHÔNG dùng `span` cố định với `column` responsive
Gặp thật ở `ReportCustomerDetailModal.tsx` (trang `/reports`, xem `WORKFLOW_LOG.md` mục sửa 2 warning này):

1. **`labelStyle`/`contentStyle` deprecated** — dùng `styles={{ label: {...}, content: {...} }}` (cùng pattern
   `styles.content` đã dùng ở `Statistic`).
   - **BAD:** `<Descriptions labelStyle={{ width: 150 }} />`
   - **GOOD:** `<Descriptions styles={{ label: { width: 150 } }} />`

2. **`column={{ xs: 1, sm: 2 }}` (object responsive) + `<Descriptions.Item span={2}>` cố định → warning
   "Sum of column `span` in a line not match `column`"**. Nguyên nhân: `span` của `Descriptions.Item` LUÔN là
   số cố định (không nhận object responsive như `column`) — ở breakpoint `xs` (column thực tế = 1), item khai
   `span={2}` vượt quá số cột hiện tại → lệch tổng.
   - **BAD:**
     ```tsx
     <Descriptions column={{ xs: 1, sm: 2 }}>
       <Descriptions.Item label="Ghi chú" span={2}>...</Descriptions.Item>
     </Descriptions>
     ```
   - **GOOD:** tự tính SỐ CỘT hiện tại bằng `Grid.useBreakpoint()`, dùng chung 1 biến `number` cho cả
     `column` của `<Descriptions>` lẫn `span` của các item muốn chiếm trọn 1 hàng — luôn khớp ở mọi breakpoint:
     ```tsx
     import { Grid } from 'antd';
     const screens = Grid.useBreakpoint();
     const infoColumn = screens.sm ? 2 : 1;
     // ...
     <Descriptions column={infoColumn} styles={{ label: { width: 150 } }}>
       <Descriptions.Item label="Ghi chú" span={infoColumn}>...</Descriptions.Item>
     </Descriptions>
     ```
   `Grid.useBreakpoint()` cần `window.matchMedia` — trong Vitest đã có polyfill sẵn ở `vitest.setup.ts`,
   không cần thêm gì khi viết test cho component dùng hook này.

```

**Customer Filters Component:**

```typescript
// components/customers/CustomerFilters.tsx
'use client';

import React from 'react';
import { Form, Row, Col, Select, DatePicker, Input, Button, Space } from 'antd';
import { SearchOutlined, ClearOutlined } from '@ant-design/icons';
import { CustomerFilters as FiltersType } from '@/lib/types/customer.types';

const { RangePicker } = DatePicker;
const { Option } = Select;

interface CustomerFiltersProps {
  filters: FiltersType;
  onFiltersChange: (filters: FiltersType) => void;
  departments: { id: number; name: string }[];
  salesUsers: { id: number; name: string }[];
  loading?: boolean;
}

export const CustomerFilters: React.FC<CustomerFiltersProps> = ({
  filters,
  onFiltersChange,
  departments,
  salesUsers,
  loading,
}) => {
  const [form] = Form.useForm();

  const handleSubmit = (values: any) => {
    const newFilters: FiltersType = {
      ...filters,
      departmentId: values.departmentId,
      salesUserId: values.salesUserId,
      status: values.status,
      search: values.search,
      dateFrom: values.dateRange?.[0]?.format('YYYY-MM-DD'),
      dateTo: values.dateRange?.[1]?.format('YYYY-MM-DD'),
      page: 1, // Reset to first page
    };
    onFiltersChange(newFilters);
  };

  const handleReset = () => {
    form.resetFields();
    onFiltersChange({ page: 1, limit: filters.limit });
  };

  return (
    <Form
      form={form}
      layout="vertical"
      onFinish={handleSubmit}
      className="mb-4 p-4 bg-gray-50 rounded-lg"
    >
      <Row gutter={16}>
        <Col xs={24} sm={12} md={6}>
          <Form.Item name="departmentId" label="Phòng ban">
            <Select
              placeholder="Chọn phòng ban"
              allowClear
              showSearch
              filterOption={(input, option) =>
                (option?.children as string)
                  .toLowerCase()
                  .includes(input.toLowerCase())
              }
            >
              {departments.map((dept) => (
                <Option key={dept.id} value={dept.id}>
                  {dept.name}
                </Option>
              ))}
            </Select>
          </Form.Item>
        </Col>

        <Col xs={24} sm={12} md={6}>
          <Form.Item name="salesUserId" label="Sales">
            <Select
              placeholder="Chọn sales"
              allowClear
              showSearch
              filterOption={(input, option) =>
                (option?.children as string)
                  .toLowerCase()
                  .includes(input.toLowerCase())
              }
            >
              {salesUsers.map((user) => (
                <Option key={user.id} value={user.id}>
                  {user.name}
                </Option>
              ))}
            </Select>
          </Form.Item>
        </Col>

        <Col xs={24} sm={12} md={6}>
          <Form.Item name="status" label="Trạng thái">
            <Select placeholder="Chọn trạng thái" allowClear>
              <Option value="closed">Đã chốt</Option>
              <Option value="pending">Chờ xử lý</Option>
              <Option value="potential">Tiềm năng</Option>
              <Option value="lost">Mất</Option>
            </Select>
          </Form.Item>
        </Col>

        <Col xs={24} sm={12} md={6}>
          <Form.Item name="dateRange" label="Ngày nhập khách">
            <RangePicker
              style={{ width: '100%' }}
              format="DD/MM/YYYY"
              placeholder={['Từ ngày', 'Đến ngày']}
            />
          </Form.Item>
        </Col>

        <Col xs={24} md={12}>
          <Form.Item name="search" label="Tìm kiếm">
            <Input
              placeholder="Tìm theo tên, số điện thoại, email..."
              prefix={<SearchOutlined />}
            />
          </Form.Item>
        </Col>

        <Col xs={24} md={12} className="flex items-end">
          <Form.Item className="mb-0 w-full">
            <Space className="w-full justify-end">
              <Button htmlType="button" onClick={handleReset} icon={<ClearOutlined />}>
                Xóa bộ lọc
              </Button>
              <Button type="primary" htmlType="submit" loading={loading}>
                Tìm kiếm
              </Button>
            </Space>
          </Form.Item>
        </Col>
      </Row>
    </Form>
  );
};
```

### 7. Route Protection (`proxy.ts` — Next.js 16 đổi tên từ `middleware.ts`)

> Code mẫu dưới đây là bản rút gọn **và đã cũ**. File thật `frontend/src/proxy.ts` (đối chiếu 22/12/2026): bỏ qua mọi
> request không phải điều hướng trang (`Sec-Fetch-Dest !== 'document'`, để script BotID ở path ngẫu nhiên không bị
> redirect); bỏ qua `/login`; coi là đã đăng nhập khi cookie cờ `azw-session === '1'` (token thật nằm ở localStorage,
> xem mục 4); chỉ còn đọc cookie `auth-storage` cũ làm fallback tương thích ngược. LUÔN đọc file thật trước khi sửa.

```typescript
// proxy.ts
import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

export function proxy(request: NextRequest) {
  const authStorage = request.cookies.get('auth-storage')?.value;
  
  let isAuthenticated = false;
  if (authStorage) {
    try {
      const parsed = JSON.parse(authStorage);
      isAuthenticated = parsed.state?.isAuthenticated || false;
    } catch (e) {
      // Invalid JSON, not authenticated
    }
  }

  const { pathname } = request.nextUrl;

  // Public routes
  const publicRoutes = ['/login', '/forgot-password'];
  const isPublicRoute = publicRoutes.some(route => pathname.startsWith(route));

  // Redirect to login if not authenticated and trying to access protected route
  if (!isAuthenticated && !isPublicRoute) {
    const loginUrl = new URL('/login', request.url);
    loginUrl.searchParams.set('from', pathname);
    return NextResponse.redirect(loginUrl);
  }

  // Redirect to dashboard if authenticated and trying to access login
  if (isAuthenticated && isPublicRoute) {
    return NextResponse.redirect(new URL('/customers', request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    '/((?!api|_next/static|_next/image|favicon.ico|public).*)',
  ],
};
```

### 8. Ant Design Theme Configuration

> ⚠️ Mẫu dưới đã cũ: theme thật nằm ở `components/providers/AppThemeProvider.tsx` (`ConfigProvider locale={viVN}`, màu
> chủ đạo/font/cỡ chữ/sáng-tối lấy từ Cài đặt người dùng, `lib/user-settings/theme-tokens.ts`). `app/layout.tsx` bọc
> `AppThemeProvider` > `AntdAppProvider`. Không hardcode màu nền trắng/chữ đen trong component (có test
> `hardcoded-colors.test.ts`) vì có chế độ Tối.

```typescript
// app/layout.tsx
import { ConfigProvider } from 'antd';
import viVN from 'antd/locale/vi_VN';
import 'dayjs/locale/vi';

const theme = {
  token: {
    colorPrimary: '#1890ff',
    borderRadius: 6,
    colorBgContainer: '#ffffff',
  },
  components: {
    Table: {
      headerBg: '#fafafa',
      headerColor: '#262626',
      rowHoverBg: '#f5f5f5',
    },
    Button: {
      controlHeight: 36,
    },
  },
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="vi">
      <body>
        <ConfigProvider theme={theme} locale={viVN}>
          {children}
        </ConfigProvider>
      </body>
    </html>
  );
}
```

### 9. Performance Optimization

> Ghi chú khớp repo: không có `CustomerDetailModal` (dùng `CustomerDetailDrawer`), và `lodash` KHÔNG có trong
> `package.json` — debounce dùng hook `lib/hooks/useDebounce.ts` (`useDebounce(value, delay)`).

**Code Splitting:**
```typescript
// Dynamic import for heavy components
const CustomerDetailModal = dynamic(
  () => import('@/components/customers/CustomerDetailModal'),
  {
    loading: () => <Spin />,
    ssr: false,
  }
);
```

**Debounced Search:**
```typescript
import { useMemo } from 'react';
import debounce from 'lodash/debounce';

const debouncedSearch = useMemo(
  () => debounce((value: string) => {
    onFiltersChange({ ...filters, search: value, page: 1 });
  }, 300),
  [filters, onFiltersChange]
);
```

**Memoization:**
```typescript
import { useMemo } from 'react';

const sortedCustomers = useMemo(() => {
  return [...customers].sort((a, b) => 
    new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime()
  );
}, [customers]);
```

### 10. Error Handling

> Ghi chú khớp repo: không có `components/common/ErrorBoundary.tsx`. Dự án dùng error boundary của App Router:
> `app/error.tsx`, `app/(dashboard)/error.tsx`, `app/global-error.tsx` (gửi lỗi lên Sentry). Lỗi API hiển thị qua
> interceptor axios / `lib/utils/error-message.util.ts`.

**Error Boundary Component:**
```typescript
// components/common/ErrorBoundary.tsx
'use client';

import React from 'react';
import { Button, Result } from 'antd';

interface Props {
  children: React.ReactNode;
}

interface State {
  hasError: boolean;
  error?: Error;
}

export class ErrorBoundary extends React.Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { hasError: false };
  }

  static getDerivedStateFromError(error: Error): State {
    return { hasError: true, error };
  }

  componentDidCatch(error: Error, errorInfo: React.ErrorInfo) {
    console.error('Error caught by boundary:', error, errorInfo);
  }

  render() {
    if (this.state.hasError) {
      return (
        <Result
          status="error"
          title="Đã có lỗi xảy ra"
          subTitle="Xin lỗi, đã có lỗi không mong muốn. Vui lòng thử lại."
          extra={
            <Button type="primary" onClick={() => window.location.reload()}>
              Tải lại trang
            </Button>
          }
        />
      );
    }

    return this.props.children;
  }
}
```

### 11. Utility Functions

> Ghi chú khớp repo: không có `lib/utils/formatters.ts` / `validators.ts`. Hàm thuần nằm theo nghiệp vụ trong
> `lib/utils/` (vd `format-ago.ts`, `date-vn.ts`, `password-policy.ts`, `table-scroll.ts`), mỗi file có `*.test.ts` cạnh bên.
> Mẫu dưới chỉ minh hoạ.

**Formatters:**
```typescript
// lib/utils/formatters.ts
import dayjs from 'dayjs';

export const formatCurrency = (amount: number): string => {
  return new Intl.NumberFormat('en-US', {
    style: 'currency',
    currency: 'USD',
  }).format(amount);
};

export const formatDate = (date: string | Date, format = 'DD/MM/YYYY'): string => {
  return dayjs(date).format(format);
};

export const formatPhone = (phone: string): string => {
  // Format: 090 123 4567
  return phone.replace(/(\d{3})(\d{3})(\d{4})/, '$1 $2 $3');
};

export const truncateText = (text: string, maxLength = 50): string => {
  if (text.length <= maxLength) return text;
  return `${text.substring(0, maxLength)}...`;
};
```

**Validators:**
```typescript
// lib/utils/validators.ts
export const isValidVietnamesePhone = (phone: string): boolean => {
  const regex = /^(09|08|07|03|05)[0-9]{8}$/;
  return regex.test(phone);
};

export const isValidEmail = (email: string): boolean => {
  const regex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return regex.test(email);
};
```

### 12. Testing

> Ghi chú khớp repo: test chạy bằng **Vitest** (`npm test` = `vitest run`, cấu hình `vitest.config.mts` +
> `vitest.setup.ts` có polyfill `matchMedia`), không phải Jest — dùng `vi.fn()` thay `jest.fn()`. File test đặt cạnh
> code (`*.test.ts(x)`); test viewport mobile dùng `setViewport()` ở `src/test-utils/viewport.ts`.

**Component Test Example:**
```typescript
// components/customers/CustomerTable.test.tsx
import { render, screen, fireEvent } from '@testing-library/react';
import { CustomerTable } from './CustomerTable';

const mockCustomers = [
  {
    id: 1,
    name: 'Test Customer',
    phone: '0901234567',
    source: 'Facebook',
    status: 'pending',
    // ... other fields
  },
];

describe('CustomerTable', () => {
  it('renders customer data correctly', () => {
    render(
      <CustomerTable
        customers={mockCustomers}
        total={1}
        page={1}
        pageSize={20}
        loading={false}
        onPageChange={jest.fn()}
        onEdit={jest.fn()}
        onShare={jest.fn()}
      />
    );

    expect(screen.getByText('Test Customer')).toBeInTheDocument();
    expect(screen.getByText('0901234567')).toBeInTheDocument();
  });

  it('calls onEdit when edit button is clicked', () => {
    const onEdit = jest.fn();
    render(
      <CustomerTable
        customers={mockCustomers}
        total={1}
        page={1}
        pageSize={20}
        loading={false}
        onPageChange={jest.fn()}
        onEdit={onEdit}
        onShare={jest.fn()}
      />
    );

    const editButton = screen.getByText('Sửa');
    fireEvent.click(editButton);

    expect(onEdit).toHaveBeenCalledWith(mockCustomers[0]);
  });
});
```

## Checklist Before Code Commit

- [ ] All types defined in TypeScript (no `any`)
- [ ] Components use Ant Design consistently
- [ ] API calls use the axios instance
- [ ] Loading states handled
- [ ] Error states handled with user-friendly messages
- [ ] Forms have validation
- [ ] Responsive design tested (mobile + desktop)
- [ ] No console.logs in production code
- [ ] Vietnamese translations used
- [ ] Performance optimization (memoization, debouncing)
- [ ] Accessibility considered (ARIA labels, keyboard navigation)
- [ ] Nút/Form ghi dữ liệu có guard chống bấm 2 lần bằng ref (mục 8.2), Đăng xuất dùng `logoutThenRedirect`
- [ ] Sửa trang/permission → cập nhật bài `guides-content/<slug>.md` (map ở `lib/guides/guide-slugs.ts`; test
      `nav-guide-coverage.test.ts` đỏ nếu mục menu mới thiếu bài) rồi chạy `npm run guides:sync -- --apply` ở backend
- [ ] Trang mới: thêm mục `nav-config.tsx` (kèm `permission`), nhánh pathname → key trong `(dashboard)/layout.tsx`,
      migration seed permission ở BE nếu có quyền mới, nhãn ở `lib/permissions/resource-labels.ts` (mẫu: `cong-cu-tai-lieu`)
- [ ] `npm test`, `npx tsc --noEmit`, `npm run build` qua

## Common Mistakes to Avoid

❌ **NEVER:**
- Store sensitive data in localStorage (use httpOnly cookies for tokens) — ⚠️ lưu ý thực tế: token JWT của repo ĐANG
  nằm trong localStorage (`auth.store.ts`, đổi từ cookie ngày 2026-09-25 vì cookie vượt 4KB), cookie chỉ còn cờ
  `azw-session`. Đừng thêm dữ liệu nhạy cảm khác vào localStorage.
- Skip loading/error states
- Use inline styles (use Tailwind classes)
- Forget to cleanup useEffect dependencies
- Hardcode API URLs (use environment variables)
- Skip TypeScript types
- Ignore mobile responsive design

✅ **ALWAYS:**
- Use TypeScript strictly
- Handle loading/error states
- Use Ant Design components consistently
- Implement proper authentication flow
- Test on different screen sizes
- Use Vietnamese labels
- Follow the file structure

## References
- [Next.js Documentation](https://nextjs.org/docs)
- [Ant Design Components](https://ant.design/components/overview)
- [React Query](https://tanstack.com/query/latest)
- [Zustand](https://github.com/pmndrs/zustand)

## 13. UI Labeling & Sales Assignment Convention (MANDATORY)

To ensure clarity in ownership and data flow, follow these naming conventions across all pages:

### 13.1. User Interaction Labels
- **BAD:** "Data Owner" (Too vague)
- **GOOD:** "**Người tạo**" (Reference to the record creator/uploader)
- **GOOD:** "**Sales Phụ trách chính**" (Reference to the Primary Sales responsible for closing)
- **GOOD:** "**Sales được chia**" (Reference to Shared Sales assisting with the data)

### 13.2. Visual Hierarchy in Tables
- Display **Primary Sales** as the main name with a blue background Tag.
- Display **Shared Sales** as a count badge (e.g., `+2`) with a Tooltip containing the full list of names.
- Code thật dùng chung: `renderSalesTag` trong `components/customers/CustomerCells.tsx` (trang Khách hàng + mẫu minh hoạ Hướng dẫn).

### 13.3. Customer Assignment Indication
In the Assignment/Sharing screens (e.g., `/chia-data`), use a specific icon to help the user identify their own assigned data.
- **Icon:** `👤` (User icon)
- **Color:** `green`
- **Logic:** `isMyPrimary = record.salesUser?.id === user?.id` (code thật ở `chia-data/page.tsx`, hiện `<Tag color="green">👤</Tag>` kèm Tooltip "Bạn đang là Sales phụ trách chính")

### 14. Audit Tooltip & Data Enrichment (NEW)

**Standard Audit Tooltip UI:**
When displaying "Created By" or "Updated By" information, use a standardized rich tooltip with `InfoCircleOutlined`. 

**Backend Data Handling:**
Frontend must handle both `fullName` (preferred) and `name` (legacy fallback) from the user objects.

```tsx
// Standard renderAuditTrail helper
const renderAuditTrail = (record: Customer) => {
  // Debug logs are encouraged during development for verification
  console.log('Tooltip record:', record); 
  
  const creatorName = record.createdBy?.fullName || record.createdBy?.name || 'Không xác định';
  const updaterName = record.updatedBy?.fullName || record.updatedBy?.name;
  const createdAt = record.createdAt ? dayjs(record.createdAt).format('HH:mm DD/MM/YYYY') : '—';
  const updatedAt = record.updatedAt ? dayjs(record.updatedAt).format('HH:mm DD/MM/YYYY') : null;

  return (
    <div style={{ minWidth: 200, padding: '4px' }}>
      <div>
        <strong>Tạo bởi:</strong> {creatorName}
        <br />
        <span style={{ fontSize: 12, color: 'rgba(255,255,255,0.65)' }}>{createdAt}</span>
      </div>
      <Divider style={{ margin: '8px 0', borderColor: 'rgba(255,255,255,0.2)' }} />
      {record.updatedBy ? (
        <div>
          <strong>Sửa cuối:</strong> {updaterName}
          <br />
          <span style={{ fontSize: 12, color: 'rgba(255,255,255,0.65)' }}>{updatedAt}</span>
        </div>
      ) : (
        <div style={{ color: 'rgba(255,255,255,0.45)', fontStyle: 'italic' }}>Chưa có chỉnh sửa</div>
      )}
    </div>
  );
};
```

> Ghi chú: `console.log` debug trong mẫu trên mâu thuẫn với Checklist "No console.logs in production code".
> `customers/page.tsx` đã không còn log; `chia-data/page.tsx` (`renderAuditTrail`) vẫn còn `console.log('Tooltip record:'...)`.

**Type Parity (Interface Consistency):**
When adding audit fields to types, ensure BOTH global types (`src/lib/types/customer.types.ts`) and any inline types (e.g., in `chia-data/page.tsx`) are updated. Mismatched types are the #1 cause of "Property does not exist" build errors.

**Tooltip Icon Usage:**
Avoid hardcoded "Admin" labels. Use the `record.createdBy` object populated by the backend. Use `InfoCircleOutlined` for the trigger icon.
```tsx
<Tooltip title={renderAuditTrail(record)}>
  <InfoCircleOutlined style={{ color: '#1890ff', cursor: 'help' }} />
</Tooltip>
```

### 15. Công cụ tài liệu (`/cong-cu-tai-lieu`) & header bảo mật `next.config.js` (2d6f74e)

**Trang Công cụ tài liệu** (`app/(dashboard)/cong-cu-tai-lieu/page.tsx`): 11 công cụ (gộp/tách/xoay-xoá/đánh số trang
PDF, ảnh ↔ PDF, PDF → Word/TXT nhãn "Thử nghiệm", Word/Excel/CSV → PDF qua hộp thoại In, OCR Việt/Anh, xem & xoá thông
tin ẩn PDF), mở bằng `?tool=<id>` (id trong `lib/doc-tools/tools.ts`).
- **Mọi xử lý chạy trên trình duyệt**: không API BE, không bảng DB, file không gửi lên server. Không thêm endpoint
  upload cho trang này.
- **Quyền** `document_tools.use` (`DOC_TOOLS_PERMISSION`): gate thuần FE — ẩn menu (`nav-config.tsx`) + trang tự
  `router.replace('/')` khi thiếu quyền. Quyền được seed cho mọi role bởi migration BE
  `1786560000000-SeedDocumentToolsPermission` — chưa chạy migration thì trang bị ẩn. Sidebar có nhóm mặc định "Công cụ"
  (`lib/user-settings/sidebar.ts`).
- **`lib/doc-tools/`**: `pdf-ops.ts` (pdf-lib) chạy trong Web Worker `pdf-ops.worker.ts` qua `run-pdf-op.ts` (tự chạy ở
  luồng chính nếu không tạo được worker); `pdfjs.ts` dùng bản **legacy** của pdfjs-dist (bản thường lỗi trên Chrome 143);
  `ocr.ts` (tesseract.js); `docx-writer.ts`, `sheet.ts`, `print.ts`, `download.ts`; `files.ts` giới hạn mặc định 50 MB/file,
  150 MB tổng, 30 file; `use-doc-job.ts` điều phối 1 việc (chặn chạy chồng, Huỷ/đổi file/rời trang = abort, kết quả lượt cũ
  về muộn bị bỏ, lỗi tiếng Việt).
- **CDN**: lõi OCR, dữ liệu ngôn ngữ, bộ giải mã wasm/cmap của pdf.js tải từ `cdn.jsdelivr.net` với phiên bản ghim ở
  `lib/doc-tools/cdn.ts`, PHẢI trùng `package.json` (`pdfjs-dist` 6.5.438, `tesseract.js` 7.0.0 — test ở `misc.test.ts`).
  Nâng 2 gói này thì sửa `cdn.ts` cùng lúc. Mạng công ty chặn jsDelivr thì OCR không chạy.

**`next.config.js` — header bảo mật** (áp cho `/:path*`): `X-Content-Type-Options`, `X-Frame-Options: SAMEORIGIN`,
`Referrer-Policy`, `Permissions-Policy`, HSTS, `X-Robots-Tag: noindex, nofollow, noarchive` (2d6f74e), và CSP.
- CSP mặc định **Report-Only**; đặt biến môi trường `CSP_ENFORCE=true` để chặn thật. `connect-src` lấy origin từ
  `NEXT_PUBLIC_API_URL` + B2 + Sentry + jsDelivr; `script-src` có `'wasm-unsafe-eval'` + `https://cdn.jsdelivr.net`
  cho Công cụ tài liệu (2d6f74e) và TradingView. Thêm thư viện/tài nguyên ngoài mới thì phải thêm domain vào CSP.
- `poweredByHeader: false` (ẩn `X-Powered-By`), `app/robots.ts` chặn mọi bot, `metadata.robots` noindex (2d6f74e).
- `/api/auth/register` (Route Handler) chuyển IP người dùng sang BE bằng header `x-az-client-ip` kèm secret
  `FIREWALL_BYPASS_SECRET`; BE phải đặt cùng giá trị biến này, thiếu thì BE không tin header IP từ FE (RL-01, 2d6f74e).
