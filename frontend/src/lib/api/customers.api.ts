import axiosInstance from './axios-instance';
import { Customer, PaginatedResponse, CustomerStats, Deposit, Withdrawal, CustomerFinanceSummary, CustomerStatsPeriod, CustomerPeriodStats, CustomerHistoryResponse } from '../types/customer.types';

/** Chi tiết thống kê 1 loại trùng lặp TRONG KỲ - khớp `DuplicateStatsDetail` ở BE `customers-invalid-stats.service.ts`. */
export interface DuplicateStatsDetail {
  /** Khách nhập trong kỳ có SĐT/Email (mẫu số của tỷ lệ). */
  totalWithValue: number;
  /** Bản ghi trùng (nhập SAU bản gốc) phát sinh trong kỳ. */
  redundantCount: number;
  /** Số cụm có bản trùng phát sinh trong kỳ. */
  groupCount: number;
  /** Tổng khách trong các cụm đó (gồm bản gốc, kể cả nhập ngoài kỳ). */
  affectedCustomers: number;
  duplicateRatePercent: number | null;
  /** `redundantCount` của kỳ liền trước cùng độ dài; `null` khi kỳ không đủ 2 mốc. */
  previousRedundantCount: number | null;
  maxGroupSize: number;
  crossSalesGroups: number;
  sameSalesGroups: number;
  /** Cụm có ≥ 2 Marketing (marketingUserId) khác nhau cùng nhập 1 khách. */
  crossMarketingClusters: number;
  /** Cụm có bản ghi gán Marketing nhưng chỉ 1 người duy nhất. */
  sameMarketingClusters: number;
  /** Cụm mà mọi bản ghi đều chưa gán Marketing phụ trách. */
  noMarketingClusters: number;
  /** Cụm có thành viên "đã vào" ≥ 2 nhóm liên kết khác nhau - nguyên nhân phổ biến gây trùng. */
  crossGroupClusters: number;
  /** Cụm chỉ nằm trong đúng 1 nhóm liên kết. */
  singleGroupClusters: number;
  /** Cụm không có bản ghi nào đã vào nhóm liên kết nào. */
  noGroupClusters: number;
  /** Bản dư (trong kỳ) mà bản ghi chưa gán Marketing - không quy được cho ai. */
  unassignedMarketingRedundant: number;
  /** Marketing tạo nhiều bản dư nhất trong kỳ (chỉ tính bản ghi đã gán Marketing). */
  topMarketers: Array<{ userId: number; name: string; redundantCount: number; clusterCount: number }>;
  /** Từng nhóm liên kết: số cụm trùng có mặt + số bản dư (trong kỳ) thuộc nhóm đó. */
  groupStats: Array<{ groupId: number; name: string; clusterCount: number; redundantCount: number }>;
  /** Cặp nhóm liên kết hay "dính" cùng 1 cụm trùng nhất. */
  groupPairs: Array<{ groupAId: number; groupAName: string; groupBId: number; groupBName: string; clusterCount: number }>;
  sizeDistribution: Array<{ label: string; groups: number }>;
  /** `date` = 'YYYY-MM-DD' (granularity day) hoặc 'YYYY-MM' (month). */
  trend: Array<{ date: string; redundant: number }>;
  topCreators: Array<{ userId: number; name: string; redundantCount: number }>;
  topGroups: Array<{
    key: string;
    size: number;
    newInPeriod: number;
    distinctSales: number;
    salesNames: string[];
    distinctMarketing: number;
    marketingNames: string[];
    distinctGroups: number;
    groupNames: string[];
    latestCreatedAt: string;
  }>;
}

export interface InvalidDataStatsPeriod {
  from: string;
  to: string;
  allTime: boolean;
  granularity: 'day' | 'month';
  spanDays: number;
}

export interface InvalidDataStats {
  generatedAt: string;
  invalidType: string;
  period: InvalidDataStatsPeriod;
  overview: {
    /** Khách nhập trong kỳ. */
    totalCustomers: number;
    future_date: number;
    missing_phone: number;
    missing_email: number;
    duplicate_phone: { redundant: number; groups: number };
    duplicate_email: { redundant: number; groups: number };
  };
  /** Khách có "Ngày nhập thực tế" sau hôm nay (dữ liệu bất thường, độc lập với kỳ). */
  futureCreatedCount: number;
  /** `null` khi `invalidType` không phải loại trùng lặp. */
  duplicate: DuplicateStatsDetail | null;
}

export const customersApi = {
  getCustomers: async (params?: {
    page?: number;
    limit?: number;
    search?: string;
    status?: string;
    source?: string;
    salesUserId?: number;
    marketingUserId?: number;
    creatorId?: number;
    departmentId?: number;
    sortField?: string;
    sortOrder?: 'ASC' | 'DESC';
    dateFrom?: string;
    dateTo?: string;
    joinedGroups?: 'joined' | 'not_joined';
    // Lọc khách đã join ĐÚNG 1 nhóm liên kết (link_groups.id).
    groupId?: number;
    // Lọc theo UTM (utms.id).
    utmId?: number;
    // DEP-FILTER-01: khách Đã nạp / Chưa nạp lần nào.
    depositStatus?: 'deposited' | 'not_deposited';
  }): Promise<PaginatedResponse<Customer>> => {
    const response = await axiosInstance.get('/customers', { params });
    return response.data;
  },

  // Deep-link `/customers?id=X`: BE trả khách X đang nằm ở TRANG nào của bảng
  // với đúng bộ lọc + sắp xếp hiện tại (xem CustomersService.locateInList()).
  locateInList: async (
    id: number,
    params?: Record<string, unknown>,
  ): Promise<{ found: boolean; position: number | null; page: number; limit: number }> => {
    const response = await axiosInstance.get(`/customers/${id}/locate`, { params });
    return response.data;
  },

  // Danh sách "Người nhập Data" cho dropdown filter - CHỈ user đã từng tạo
  // >=1 khách hàng (tách riêng khỏi Marketing vì người nhập data có thể ở
  // phòng ban khác) - xem CustomersController.getCreators().
  getCreators: async (): Promise<{ id: number; name: string }[]> => {
    const response = await axiosInstance.get('/customers/creators');
    return response.data;
  },

  getStats: async (params?: Record<string, unknown>): Promise<CustomerStats> => {
    const response = await axiosInstance.get('/customers/stats', { params });
    return response.data;
  },

  getPeriodStats: async (params: { period: CustomerStatsPeriod; anchor?: string }): Promise<CustomerPeriodStats> => {
    const response = await axiosInstance.get('/customers/stats/period', { params });
    return response.data;
  },

  /** Modal "Khách mới": có `from/to` (kỳ thống kê đang xem) -> khách có Ngày nhập trong kỳ + tổng thật `todayTotal`. */
  getStatsToday: async (
    window?: { from: string; to: string },
  ): Promise<{ todayList: Customer[]; historyList: Customer[]; todayTotal?: number }> => {
    const response = await axiosInstance.get('/customers/stats/today', { params: window });
    return response.data;
  },

  /** Modal "Chốt thành công": có `from/to` -> Đã chốt có Ngày chốt trong kỳ / Nhập trong kỳ chưa chốt (+ tổng thật). */
  getStatsByStatus: async (
    window?: { from: string; to: string },
  ): Promise<{ closed: Customer[]; notClosed: Customer[]; closedTotal?: number; notClosedTotal?: number }> => {
    const response = await axiosInstance.get('/customers/stats/by-status', { params: window });
    return response.data;
  },

  /**
   * Report data cũ đang vi phạm quy tắc "Ngày nhập data không được ở
   * tương lai" (inputDate > hôm nay theo giờ VN) — hữu ích để rà soát các
   * bản ghi nhập sai từ trước khi có validation này.
   *
   * `invalidType` cũng nhận 'duplicate_phone'/'duplicate_email' (cảnh báo
   * khách hàng bị trùng SĐT/Email, không tính trùng Tên) — 2 loại này BE
   * trả kèm `duplicateGroupCount` (số GIÁ TRỊ đang bị trùng, khác `total`
   * là số DÒNG khách hàng) và mỗi dòng data có thêm `duplicateGroupKey` để
   * FE tô nhóm liền kề — xem customer.types.ts.
   */
  getInvalidDataReport: async (params?: {
    invalidType?: string;
    page?: number;
    limit?: number;
    search?: string;
    status?: string;
    // ⚠️ MỚI (yêu cầu người dùng): filter Người tạo/Sales phụ trách/
    // Marketing phụ trách - ĐÚNG tên param dùng chung với getCustomers().
    salesUserId?: number;
    marketingUserId?: number;
    creatorId?: number;
    // ⚠️ MỚI (yêu cầu người dùng: filter + cột "Đã tham gia nhóm") - ĐÚNG
    // tên param/kiểu dữ liệu dùng chung với getCustomers() ở /customers.
    joinedGroups?: 'joined' | 'not_joined';
    // Lọc theo CỤ THỂ 1 nhóm liên kết (link_groups.id) - kết hợp với
    // `joinedGroups`: không truyền/joined = đã join nhóm này, not_joined = chưa join.
    groupId?: number;
    // Lọc theo UTM (utms.id).
    utmId?: number;
    // ⚠️ MỚI (yêu cầu người dùng): 2 khoảng ngày lọc RIÊNG - ĐÚNG tên param
    // dùng chung với getUnassigned()/getAssigned() ở /chia-data. `dateFrom`/
    // `dateTo` lọc "Ngày nhập" (inputDate), `createdAtFrom`/`createdAtTo`
    // lọc "Ngày nhập thực tế" (createdAt, có giờ:phút).
    dateFrom?: string;
    dateTo?: string;
    createdAtFrom?: string;
    createdAtTo?: string;
  }): Promise<
    PaginatedResponse<Customer> & {
      checkedAgainst: string;
      invalidType: string;
      duplicateGroupCount?: number;
    }
  > => {
    const response = await axiosInstance.get('/customers/reports/invalid-data', { params });
    return response.data;
  },

  /**
   * Thống kê data lỗi cho tab "Thống kê" của trang /customers/reports/invalid-data.
   * Cùng permission `customers.invalid_report` + phạm vi xem với báo cáo danh sách.
   */
  getInvalidDataStats: async (params?: {
    invalidType?: string;
    /** Kỳ theo "Ngày nhập thực tế" (YYYY-MM-DD, giờ VN). Bỏ trống cả 2 = toàn bộ thời gian. */
    dateFrom?: string;
    dateTo?: string;
  }): Promise<InvalidDataStats> => {
    const response = await axiosInstance.get('/customers/reports/invalid-data/stats', { params });
    return response.data;
  },

  /**
   * Kiểm tra SĐT/Email đã tồn tại ở khách hàng khác (BẤT KỲ phạm vi nào,
   * không chỉ trong quyền xem của người gọi) TRƯỚC khi tạo/sửa - phục vụ
   * Modal cảnh báo "SĐT này đã được X thêm..." ở `CustomerForm.tsx`.
   * BE cố tình chỉ trả về thông tin TỐI THIỂU (không có id/SĐT/Email đầy
   * đủ/note của khách hàng đã tồn tại đó) - xem
   * `CustomersService.checkDuplicateContact()`.
   */
  checkDuplicateContact: async (params: {
    phone?: string;
    email?: string;
    excludeId?: number;
  }): Promise<{
    hasDuplicate: boolean;
    phoneMatch: { creatorName: string; salesUserName: string | null; groupNames: string[] } | null;
    emailMatch: { creatorName: string; salesUserName: string | null; groupNames: string[] } | null;
  }> => {
    const response = await axiosInstance.get('/customers/check-duplicate', { params });
    return response.data;
  },

  getAllWithdrawalsStats: async (params?: { startDate?: string; endDate?: string }): Promise<Withdrawal[]> => {
    const response = await axiosInstance.get<Withdrawal[]>('/customers/stats/withdrawals', { params });
    return response.data;
  },

  getAllDepositsStats: async (params?: { 
    startDate?: string; 
    endDate?: string;
    sortBy?: string;
    sortOrder?: 'ASC' | 'DESC';
  }): Promise<Deposit[]> => {
    const response = await axiosInstance.get('/customers/stats/deposits', { params });
    return response.data;
  },

  createCustomer: async (data: any): Promise<Customer> => {
    const response = await axiosInstance.post<Customer>('/customers', data);
    return response.data;
  },

  getCustomer: async (id: number): Promise<Customer> => {
    const response = await axiosInstance.get(`/customers/${id}`);
    return response.data;
  },

  updateCustomer: async (id: number, data: any): Promise<Customer> => {
    const response = await axiosInstance.patch<Customer>(`/customers/${id}`, data);
    return response.data;
  },

  /** Đổi trạng thái nhiều khách (≤ 500). BE trả 200 kèm `failed`/`unchanged`; có `operationId` để Hoàn tác 5 phút. */
  bulkStatus: async (customerIds: number[], status: string) => {
    const response = await axiosInstance.patch<{
      succeeded: number[];
      unchanged: number[];
      failed: Array<{ id: number; reason: string }>;
      operationId: number | null;
      undoExpiresInSeconds: number | null;
    }>('/customers/bulk-status', { customerIds, status });
    return response.data;
  },

  /** Gỡ UTM khỏi nhiều khách (BE trả 200 kèm `failed` từng khách - không toast lỗi N lần). */
  bulkRemoveUtm: async (utmId: number, customerIds: number[]) => {
    const response = await axiosInstance.patch<{
      succeeded: number[];
      failed: Array<{ id: number; reason: string }>;
    }>('/customers/bulk-remove-utm', { utmId, customerIds });
    return response.data;
  },

  createNote: async (id: number, data: { note: string; noteType?: string; isImportant?: boolean }) => {
    const response = await axiosInstance.post(`/customers/${id}/notes`, data);
    return response.data;
  },

  updateNote: async (
    customerId: number,
    noteId: number,
    data: { note?: string; noteType?: string; isImportant?: boolean },
  ) => {
    const response = await axiosInstance.patch(`/customers/${customerId}/notes/${noteId}`, data);
    return response.data;
  },

  deleteNote: async (customerId: number, noteId: number) => {
    const response = await axiosInstance.delete(`/customers/${customerId}/notes/${noteId}`);
    return response.data;
  },

  createDeposit: async (id: number, data: { amount: number; depositDate: string; broker?: string; note?: string }) => {
    const response = await axiosInstance.post(`/customers/${id}/deposits`, data);
    return response.data;
  },

  getCustomerDeposits: async (id: number): Promise<Deposit[]> => {
    const response = await axiosInstance.get(`/customers/${id}/deposits`);
    return response.data;
  },

  // Chỉ sửa GHI CHÚ phiếu nạp (số tiền cố định - sai thì Xoá). note='' = xoá ghi chú.
  updateDepositNote: async (id: number, note: string): Promise<Deposit> => {
    const response = await axiosInstance.patch<Deposit>(`/customers/deposits/${id}`, { note });
    return response.data;
  },

  deleteDeposit: async (id: number) => {
    const response = await axiosInstance.delete(`/customers/deposits/${id}`);
    return response.data;
  },

  // ── Rút tiền (W4) - route BE: POST/GET :id/withdrawals, PATCH/DELETE withdrawals/:id, GET :id/finance-summary ──
  createWithdrawal: async (id: number, data: { amount: number; withdrawalDate: string; broker?: string; note?: string }): Promise<Withdrawal> => {
    const response = await axiosInstance.post<Withdrawal>(`/customers/${id}/withdrawals`, data);
    return response.data;
  },

  getCustomerWithdrawals: async (id: number): Promise<Withdrawal[]> => {
    const response = await axiosInstance.get<Withdrawal[]>(`/customers/${id}/withdrawals`);
    return response.data;
  },

  // Chỉ sửa GHI CHÚ phiếu rút (số tiền cố định - sai thì Xoá). note='' = xoá ghi chú.
  updateWithdrawalNote: async (id: number, note: string): Promise<Withdrawal> => {
    const response = await axiosInstance.patch<Withdrawal>(`/customers/withdrawals/${id}`, { note });
    return response.data;
  },

  deleteWithdrawal: async (id: number) => {
    const response = await axiosInstance.delete(`/customers/withdrawals/${id}`);
    return response.data;
  },

  /** Tab "Lịch sử cập nhật": audit log của riêng 1 khách (sửa, ghi chú, nạp / rút, chia data, nhóm) + người thực hiện. */
  getCustomerHistory: async (
    id: number,
    params: { page?: number; limit?: number; userId?: number; action?: string } = {},
  ): Promise<CustomerHistoryResponse> => {
    const response = await axiosInstance.get<CustomerHistoryResponse>(`/customers/${id}/history`, { params });
    return response.data;
  },

  getCustomerFinanceSummary: async (id: number): Promise<CustomerFinanceSummary> => {
    const response = await axiosInstance.get<CustomerFinanceSummary>(`/customers/${id}/finance-summary`);
    return response.data;
  },

  deleteCustomer: async (id: number) => {
    const response = await axiosInstance.delete(`/customers/${id}`);
    return response.data;
  },

  getTrash: async (params?: { page?: number; limit?: number; search?: string; source?: string; salesUserId?: number; deletedById?: number; dateFrom?: string; dateTo?: string }): Promise<PaginatedResponse<Customer>> => {
    const response = await axiosInstance.get('/customers/trash', { params });
    return response.data;
  },

  restoreCustomer: async (id: number) => {
    const response = await axiosInstance.patch(`/customers/trash/${id}/restore`);
    return response.data;
  },

  hardDeleteCustomer: async (id: number) => {
    const response = await axiosInstance.delete(`/customers/trash/${id}/hard-delete`);
    return response.data;
  },
};