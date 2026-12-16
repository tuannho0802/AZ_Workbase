export interface CustomerNote {
  id: number;
  customerId: number;
  note: string;
  noteType: 'general' | 'call' | 'meeting' | 'follow_up';
  isImportant: boolean;
  createdBy: number;
  createdByUser?: {
    id: number;
    name: string;
    fullName?: string;
    email?: string;
  };
  // NULL nếu ghi chú chưa từng được sửa. Chỉ hiện dòng hệ thống "Sửa cuối
  // bởi" trên UI khi `updatedBy` khác `createdBy` (2 người khác nhau cùng
  // chạm vào 1 note) - xem CustomerNotesTab.tsx.
  updatedBy?: number | null;
  updatedByUser?: {
    id: number;
    name: string;
    fullName?: string;
    email?: string;
  } | null;
  // Số lần ghi chú đã được SỬA (không tính lần tạo đầu tiên) - luôn hiện
  // trên UI cạnh thời gian sửa cuối khi > 0, bất kể người sửa cuối có
  // trùng người tạo hay không (khác `updatedBy` - chỉ dùng để hiện TÊN
  // người sửa khi khác người tạo).
  editCount: number;
  createdAt: string;
  updatedAt?: string;
}

export interface RecentNote {
  id: number;
  note: string;
  createdAt: string;
  createdByName: string | null;
}

export interface Deposit {
  id: number;
  customerId: number;
  amount: number;
  depositDate: string;
  broker?: string;
  note?: string;
  createdById?: number;
  createdBy?: {
    id: number;
    name: string;
    fullName?: string;
    email?: string;
  };
  updatedBy?: {
    id: number;
    name: string;
    fullName?: string;
    email?: string;
  };
  updatedAt?: string;
  createdAt: string;
  customer?: {
    id: number;
    name: string;
    phone: string;
    salesUser?: {
      name: string;
      email?: string;
    };
  };
}

export interface Withdrawal {
  id: number;
  customerId: number;
  amount: number;
  withdrawalDate: string;
  broker?: string | null;
  note?: string | null;
  createdBy?: { id: number; name: string; email?: string } | null;
  /** Chỉ GET /customers/stats/withdrawals trả kèm. */
  customer?: { id: number; name: string; salesUser?: { id: number; name: string; email?: string } | null };
  createdAt: string;
}

/** GET /customers/:id/finance-summary - TOÀN THỜI GIAN của 1 khách (SUM trong DB, không cộng từ danh sách 50 phiếu). */
export interface CustomerFinanceSummary {
  totalDeposit: number;
  totalWithdrawal: number;
  /** = nạp - rút, làm tròn 2 số lẻ, CÓ THỂ ÂM. */
  netDeposit: number;
  depositCount: number;
  withdrawalCount: number;
}

export interface CustomerStats {
  totalCustomers: number;
  newToday: number;
  closedTotal: number;
  pendingTotal: number;
  potentialTotal: number;
  totalDepositAmount: number;
  /** [W3] Đã rút - cùng phạm vi/bộ lọc/khung ngày với totalDepositAmount. Optional: BE cũ chưa trả. */
  totalWithdrawalAmount?: number;
  /** [W3] Nạp thực = nạp - rút (có thể âm). */
  netDepositAmount?: number;
}

// ── Thống kê khách theo giai đoạn (GET /customers/stats/period) ──
export type CustomerStatsPeriod = 'day' | 'week' | 'month' | 'year';

export interface CustomerPeriodWindowStats {
  /** Giai đoạn NHẬP: khách có inputDate trong kỳ; nạp = TOÀN BỘ nạp của các khách đó. */
  input: { entered: number; enteredDeposited: number; depositAmount: number; depositCount: number };
  /** Giai đoạn XỬ LÝ: khách status='closed' có closedDate trong kỳ; nạp = TOÀN BỘ nạp của các khách đó. */
  handled: { closed: number; closedDeposited: number; depositAmount: number; depositCount: number };
  /** Giai đoạn NẠP: các khoản nạp có depositDate trong kỳ (tiền thực nạp trong kỳ). */
  cash: {
    amount: number;
    depositCount: number;
    depositorCount: number;
    ftdCount: number;
    ftdAmount: number;
    redepositCount: number;
    redepositAmount: number;
    averagePerDepositor: number;
    /** Rút trong kỳ + Nạp thực (= nạp - rút). Optional: BE cũ chưa trả. */
    withdrawalAmount?: number;
    withdrawalCount?: number;
    netAmount?: number;
  };
}

export interface CustomerPeriodStats {
  period: { type: CustomerStatsPeriod; from: string; to: string; previousFrom: string; previousTo: string };
  granularity: 'day' | 'month';
  current: CustomerPeriodWindowStats;
  previous: CustomerPeriodWindowStats;
  byStatus: { code: string; name: string; color: string | null; count: number }[];
  trend: { bucket: string; entered: number; closed: number; depositAmount: number }[];
}

export interface Customer {
  id: number;
  name: string;
  phone: string;
  email?: string;
  // Nguồn giờ là free-text quản lý qua bảng media_sources (không còn ENUM
  // cứng ở DB) - xem media-sources.api.ts. Giữ string thay vì union cứng để
  // không lệch với dữ liệu thật (vd admin thêm "Zalo" sẽ không khớp type cũ).
  source: string;
  // Snapshot TÊN UTM (= utm.name khi có utmId) - giữ để tìm kiếm/xuất Excel không đổi.
  campaign?: string;
  // FK tới danh mục UTM. BE list + chi tiết trả kèm `utm` (không cần gọi thêm /utms → Employee không dính 403).
  utmId?: number | null;
  utm?: { id: number; name: string; color: string } | null;
  salesUser?: {
    id: number;
    name: string;
    fullName?: string;
    email?: string;
    role?: string;
    // ⚠️ MỚI - rà soát Vị trí 2026-09-10: BE (customers.service.ts
    // findAll()/findOne()) giờ đã JOIN salesUser.position, thêm field ở
    // đây để CustomerInfoTab.tsx hiện được Tag Vị trí cạnh Tag Role.
    // `color` luôn có giá trị (cột NOT NULL DEFAULT ở BE) - dùng để hiển
    // thị Tag vị trí đúng màu Admin đã cấu hình ở /vi-tri thay vì hardcode.
    position?: { id: number; name: string; color: string } | null;
  };
  marketingUser?: {
    id: number;
    name: string;
    fullName?: string;
    email?: string;
    role?: string;
    position?: { id: number; name: string; color: string } | null;
  };
  // ⚠️ Đồng bộ với BE (migration CreateCustomerStatuses1781400000000 đổi
  // cột `customers.status` từ ENUM cứng -> VARCHAR tự do, quản lý qua bảng
  // `customer_statuses` / trang /quan-ly-status-khach) - Union 5 giá trị cũ
  // trước đây khiến TypeScript coi 4 trạng thái mới (account_opened/
  // callback_later/nurturing_group/ib) và mọi trạng thái tuỳ chỉnh admin tự
  // thêm là lỗi kiểu dữ liệu dù BE hoàn toàn chấp nhận.
  status: string;
  broker?: string;
  inputDate: string;
  assignedDate?: string;
  closedDate?: string;
  department?: {
    id: number;
    name: string;
    color?: string;
  };
  note?: string;
  latestFTD?: number;
  totalDeposit30Days?: number;
  activeAssignees?: any[];
  // Số nhóm liên kết (Zalo/Telegram...) khách hàng ĐÃ join - tính batch 1
  // query/trang ở backend (customers.service.ts findAll()), KHÔNG phải
  // N+1 query. Chỉ có mặt khi backend trả kèm (luôn có ở findAll()).
  joinedGroupsCount?: number;
  /** Tên các nhóm đã join (kèm id) - dùng để hiển thị tag theo pattern
   * giống "Sales chính/phụ" (tên nhóm đầu + "+N", hover xem chi tiết). */
  joinedGroups?: Array<{ id: number; name: string }>;
  notes?: CustomerNote[];
  // Tối đa 5 note gần nhất (mới nhất trước) - trả kèm sẵn từ findAll() (1
  // query/trang, KHÔNG N+1) - dùng cho cột "Ghi chú gần nhất" ở bảng danh
  // sách, KHÁC với `notes` (đầy đủ, chỉ có ở findOne() khi mở chi tiết).
  recentNotes?: RecentNote[];
  deposits?: Deposit[];
  // [PERF 14A-1] `GET /customers/:id` chỉ trả số đếm (không còn mảng `deposits`); lịch sử nạp lấy qua getCustomerDeposits.
  depositCount?: number;
  createdById?: number;
  updatedById?: number;
  createdBy?: {
    id: number;
    name: string;
    fullName?: string;
    email?: string;
    // ⚠️ MỚI (report Invalid Data - UserMiniCard cột "Người tạo"): BE
    // (leftJoinAndSelect('customer.createdBy')) trả về toàn bộ User entity
    // (trừ password - @Column({select:false})), field `role` LUÔN có mặt
    // thật trên response dù trước đây type ở đây thiếu khai báo - thêm vào
    // để UserMiniCard tô đúng màu Avatar theo vai trò.
    role?: string;
  };
  updatedBy?: {
    id: number;
    name: string;
    fullName?: string;
    email?: string;
  };
  createdAt: string;
  updatedAt: string;
  deletedAt?: string;
  // Chỉ có mặt ở `GET /customers/trash` (getTrash() BE join riêng) - AI đã
  // bấm xóa mềm, hiển thị ở cột "Người xóa" trang Thùng rác bằng
  // UserMiniCard (cần `role` để tô màu Tag vai trò).
  deletedBy?: {
    id: number;
    name: string;
    fullName?: string;
    email?: string;
    role?: string;
  } | null;
  // Chỉ có mặt ở report `GET /customers/reports/invalid-data?invalidType=
  // duplicate_phone|duplicate_email` (getDuplicateContactReport() BE) — giá
  // trị SĐT/Email đã chuẩn hoá (LOWER/TRIM cho email) dùng để nhóm các
  // dòng bị trùng lại gần nhau khi tô màu ở CustomerDuplicateReportPage.
  duplicateGroupKey?: string | null;
  // ⚠️ MỚI (yêu cầu người dùng - cột "Trùng với ai" ở report Invalid Data):
  // danh sách các khách hàng KHÁC đang trùng CÙNG SĐT/Email với dòng này
  // (đã loại trừ chính nó) - chỉ có mặt ở 2 loại report duplicate_* (BE
  // getDuplicateContactReport()). Dùng `id` để điều hướng thẳng tới khách
  // hàng đó (`/customers?id=`).
  duplicatePeers?: Array<{ id: number; name: string }>;
}

export interface PaginatedResponse<T> {
  data: T[];
  total: number;
  page: number;
  limit: number;
  totalPages: number;
}

/** Tab "Lịch sử cập nhật" - 1 dòng audit log của riêng 1 khách (`GET /customers/:id/history`). */
export interface CustomerHistoryItem {
  id: number;
  action: string;
  entityType: string;
  entityId: number;
  createdAt: string;
  /** null = tài khoản đã bị xoá cứng / log hệ thống. */
  user: { id: number; name: string; deleted: boolean } | null;
  oldData: unknown;
  newData: unknown;
}

export interface CustomerHistoryResponse {
  data: CustomerHistoryItem[];
  total: number;
  page: number;
  limit: number;
  /** Người từng thao tác trên khách (cho bộ lọc), nhiều thao tác nhất trước. */
  performers: Array<{ id: number; name: string; count: number }>;
  /** Các loại thao tác đã có trên khách (cho bộ lọc). */
  actions: Array<{ action: string; count: number }>;
}
