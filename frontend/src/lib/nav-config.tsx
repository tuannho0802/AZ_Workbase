import type { ReactNode } from 'react';
import {
  TeamOutlined,
  SwapOutlined,
  CalendarOutlined,
  ProfileOutlined,
  UsergroupAddOutlined,
  CheckCircleOutlined,
  FileTextOutlined,
  SafetyOutlined,
  UserOutlined,
  DeleteOutlined,
  TagsOutlined,
  ApartmentOutlined,
  ClockCircleOutlined,
  WarningOutlined,
  BarChartOutlined,
  CrownOutlined,
  BankOutlined,
  CloudServerOutlined,
  IdcardOutlined,
  FlagOutlined,
  TagOutlined,
  ScheduleOutlined,
  BgColorsOutlined,
  HistoryOutlined,
  BellOutlined,
  SendOutlined,
  LineChartOutlined,
  LinkOutlined,
  ReadOutlined,
  HeartOutlined,
  GlobalOutlined,
  SettingOutlined,
  FundOutlined,
  FileSyncOutlined,
} from '@ant-design/icons';

export interface NavItem {
  key: string;
  label: string;
  /** Mô tả ngắn 1 dòng - chỉ dùng cho card ở trang chủ, sidebar không cần. */
  description: string;
  icon: ReactNode;
  path: string;
  /** null = mọi role đã đăng nhập đều thấy. BỎ QUA nếu `permission` có giá
   * trị (xem giải thích ở `permission` bên dưới). */
  roles: string[] | null;
  /**
   * ⚠️ Permission key ĐỘNG (vd "roles.view") - nếu có giá trị, mục này ẨN/HIỆN
   * theo permission THẬT của role hiện tại (gọi `GET /roles/my-permissions`,
   * xem `useMyPermissions.ts`), KHÔNG dùng field `roles` tĩnh phía trên nữa.
   * Đây là cách "API và UI đồng bộ": khi Admin đổi ma trận quyền ở trang
   * Phân quyền, mục nav này tự ẩn/hiện theo, không cần sửa code/deploy lại.
   *
   * CHỈ dùng field này cho mục nào ĐÃ thật sự được BE enforce qua
   * `@RequirePermission()` (xem PermissionGuard) - nếu chỉ đổi FE mà BE vẫn
   * chặn theo `@Roles()` enum cũ thì UI và API sẽ LỆCH NHAU (đúng thứ dự án
   * này đang cố tránh) - lúc đó vẫn phải dùng `roles` tĩnh như cũ.
   *
   * Có thể truyền 1 MẢNG permission key thay vì 1 chuỗi - dùng khi trang
   * đích thật sự chấp nhận "CÓ ÍT NHẤT 1 TRONG NHIỀU quyền" (OR), ví dụ
   * `/duyet-phep` cho vào được nếu có `leave_requests.view` HOẶC
   * `leave_requests.approve` (xem chính logic trong `duyet-phep/page.tsx` -
   * `if (!canView && !canApprove) { ... redirect }`). Nếu chỉ kiểm tra 1
   * trong 2 key đó ở đây, role chỉ có ĐÚNG quyền còn lại sẽ bị ẩn nhầm menu
   * dù trang thực sự cho họ vào (bug đã tìm thấy + sửa khi rà soát 2026-09 -
   * đối chiếu với `useSidebarBadgeCounts.ts` cũng dùng `leave_requests.approve`
   * cho đúng badge này, xác nhận `.view` một mình không đủ).
   */
  permission?: string | string[];
  /**
   * Guard BỔ SUNG kiểu AND: mục chỉ hiện khi role có ĐỦ TẤT CẢ các key này, DÙ đã
   * thoả `permission` (OR ở trên). Áp dụng cho cả mục có `permission` lẫn mục chỉ
   * có `roles`. Dùng khi trang đích phụ thuộc dữ liệu của module khác - vd
   * `/quan-ly-utm` đòi thêm `customers.view` vì UTM gắn với khách hàng.
   * Cũng phải tự chặn tương ứng ở route guard của trang (chống mở bằng URL).
   */
  requireAll?: string[];
  /**
   * P8: mục CHỈ dành cho Root Admin (role `admin` VÀ `isRootAdmin`), HARDCODE - không qua bảng quyền (cùng điều kiện
   * `RootAdminGuard` ở BE). Mặc định ẨN nếu chỗ gọi không truyền `isRootAdmin` (an toàn: không biết thì không hiện).
   */
  rootAdminOnly?: boolean;
}

/**
 * Nguồn cấu hình điều hướng DUY NHẤT cho cả Sidebar (layout.tsx) và trang
 * chủ (/). Trước đây sidebar tự định nghĩa role-gate rải rác từng mục ngay
 * trong layout.tsx - đúng kiểu chỗ dễ bị lệch khi thêm trang chủ cũng cần
 * hiện lại y hệt danh sách đó (xem PERMISSIONS.md - dự án đã dính bug lệch
 * FE/BE nhiều lần vì copy-paste điều kiện role ở nhiều nơi). Định nghĩa 1
 * lần ở đây, cả 2 nơi cùng filter theo `roles` - đảm bảo "sidebar có gì thì
 * trang chủ có đó" luôn đúng, không cần nhớ sửa 2 chỗ.
 *
 * Role-gate ở đây CHỈ để ẩn UI cho gọn mắt (UX) - chặn thật sự luôn nằm ở
 * BE (xem PERMISSIONS.md mục 1, nguyên tắc kỹ thuật #1).
 */
export const NAV_ITEMS: NavItem[] = [
  {
    // Đứng ĐẦU danh sách = ngay dưới "Trang chủ" ở Sidebar (mặc định; người dùng vẫn sắp xếp lại được ở Cài đặt).
    // Khớp @RequirePermission('market_news.view') ở market-news.controller.ts - mặc định mở cho mọi role trừ
    // phòng ban Media (migration CreateMarketNews1786544000000).
    key: 'tin-tuc',
    label: 'Tin tức thị trường',
    description: 'Tin tức Investing.com, lịch kinh tế Forex Factory và biểu đồ XAUUSD...',
    icon: <FundOutlined />,
    path: '/tin-tuc',
    roles: null,
    permission: 'market_news.view',
  },
  {
    key: 'customers',
    label: 'Khách hàng',
    description: 'Xem và quản lý danh sách khách hàng',
    icon: <TeamOutlined />,
    path: '/customers',
    // ⚠️ FIX BUG THẬT (rà soát permission 2026-09): trước đây `roles: null`
    // không kiểm tra gì - nhưng GET /customers đã khớp
    // @RequirePermission('customers.view') từ lâu. Nếu Admin thu hồi
    // customers.view khỏi 1 role, sidebar vẫn hiện mục này -> bấm vào dính
    // 403 (đúng loại bug đang rà soát: UI không theo kịp permission BE).
    roles: null,
    permission: 'customers.view',
  },
  {
    key: 'chia-data',
    label: 'Chia Data',
    description: 'Gán khách hàng cho sales phụ trách',
    icon: <SwapOutlined />,
    path: '/chia-data',
    // ⚠️ FIX BUG THẬT (báo cáo trực tiếp qua ảnh chụp Ma trận quyền: tắt
    // "assign" cho Employee nhưng mục "Chia Data" vẫn hiện ở sidebar). Trước
    // đây gate nhầm theo `customers.view` (permission phụ, chỉ dùng để load
    // 2 danh sách unassigned/assigned) thay vì `customers.assign` (permission
    // CHÍNH - mục đích cốt lõi của cả trang này là GÁN data, không phải chỉ
    // xem). Hệ quả: role có view nhưng KHÔNG có assign vẫn thấy mục này ở
    // sidebar, vào được cả trang, chỉ 403 khi bấm nút "Gán data" thật -
    // đúng loại bug "UI không theo kịp permission BE" đã rà soát. Route
    // guard tương ứng trong chính `chia-data/page.tsx` (redirect nếu thiếu
    // `customers.assign`) cũng đã được thêm khớp với thay đổi này.
    roles: null,
    permission: 'customers.assign',
  },
  {
    key: 'cong-viec-dinh-ky',
    label: 'Công việc định kỳ',
    description: 'Quản lý Công việc định kỳ (Ngày/Tuần/Tháng/Năm) - tạo thủ công từng kỳ, xem/sửa theo phạm vi quyền (own/phòng ban/tất cả)',
    icon: <ScheduleOutlined />,
    path: '/cong-viec-dinh-ky',
    // Khớp @RequirePermission('periodic_tasks.view') ở
    // periodic-tasks.controller.ts (seed ở migration
    // SeedPeriodicTasksPermissions1782100000000: admin+assistant=all,
    // manager=department, employee=own).
    roles: null,
    permission: 'periodic_tasks.view',
  },
  {
    key: 'lich-su-cong-viec',
    label: 'Lịch sử Công việc',
    description: 'Nhật ký thay đổi gộp của mọi Công việc định kỳ (bulk xoá, dọn dẹp theo khoảng ngày)',
    icon: <HistoryOutlined />,
    path: '/lich-su-cong-viec',
    // ⚠️ FIX BUG THẬT (migration SplitPeriodicTasksAuditViewPermission -
    // TÁCH khỏi periodic_tasks.view): trước đây tái dùng CHUNG permission
    // với mục "Công việc định kỳ" ở trên, nên Admin không thể bật/tắt trang
    // Lịch sử độc lập - giờ dùng permission RIÊNG `periodic_tasks.audit_view`,
    // khớp 2 endpoint GET `audit-logs`/`audit-logs/actions` đã đổi trong
    // `periodic-tasks.controller.ts` cùng migration. Bulk xoá/dọn dẹp vẫn
    // dùng riêng `periodic_tasks.delete` được check ở CHÍNH trang (ẩn nút,
    // không phải ẩn cả mục nav) vì đó là hành động phụ, không phải điều kiện
    // để VÀO trang.
    roles: null,
    permission: 'periodic_tasks.audit_view',
  },
  {
    key: 'hieu-suat-cong-viec',
    label: 'Hiệu suất công việc',
    description: 'Thống kê % hoàn thành, hoàn thành muộn và checklist của Công việc định kỳ theo nhân viên',
    icon: <LineChartOutlined />,
    path: '/hieu-suat-cong-viec',
    // ⚠️ CỐ Ý `roles: null` + KHÔNG khai `permission` (khác mọi mục
    // `periodic_tasks.*` khác): permission `periodic_tasks.performance_view`
    // là công tắc bật/tắt PHẠM VI XEM chứ KHÔNG phải điều kiện vào trang -
    // tắt vẫn xem được hiệu suất của CHÍNH MÌNH (BE
    // `PeriodicTaskPerformanceController` chỉ dùng JwtAuthGuard, tự fallback
    // scope `own` trong `resolveScope()`). Gate menu theo permission này sẽ
    // ẩn nhầm trang với đúng những người được phép xem phần của mình.
    roles: null,
  },
  {
    key: 'nghi-phep',
    label: 'Nghỉ phép',
    description: 'Gửi và theo dõi đơn xin nghỉ phép',
    icon: <CalendarOutlined />,
    path: '/nghi-phep',
    roles: null,
    permission: 'leave_requests.request',
  },
  {
    key: 'cong-cu-tai-lieu',
    label: 'Công cụ tài liệu',
    description: 'Gộp/tách/xoay PDF, PDF ↔ ảnh/Word, Word/Excel → PDF, OCR - xử lý ngay trên máy bạn, không tải file lên',
    icon: <FileSyncOutlined />,
    path: '/cong-cu-tai-lieu',
    // ⚠️ Gate THUẦN FE (giống `periodic_task_statuses.view`): trang không gọi API nào - file xử lý trong trình
    // duyệt, không lên server - nên không có endpoint BE để @RequirePermission. Permission vẫn có thật trong DB
    // (migration SeedDocumentToolsPermission, mặc định MỌI role) để Admin tắt/bật ở trang Phân quyền; route guard
    // trong `cong-cu-tai-lieu/page.tsx` chặn mở bằng URL.
    roles: null,
    permission: 'document_tools.use',
  },
  {
    key: 'thong-bao',
    label: 'Thông báo',
    description: 'Hộp thư thông báo của bạn (khách hàng, công việc, thông báo từ quản lý)',
    icon: <BellOutlined />,
    path: '/thong-bao',
    // Hộp thư CÁ NHÂN: chỉ cần đăng nhập, không có permission riêng (BE chỉ
    // dùng JwtAuthGuard, `recipientId` luôn = user hiện tại - xem PERMISSIONS.md
    // mục Thông báo) ⇒ `roles: null` và KHÔNG khai `permission` là ĐÚNG, khác
    // các mục khác. Số chưa đọc hiện ở badge qua `useSidebarBadgeCounts()`.
    roles: null,
  },
  {
    key: 'thong-bao-gui',
    label: 'Gửi thông báo',
    description: 'Soạn & gửi thông báo thủ công tới nhân viên/phòng ban',
    icon: <SendOutlined />,
    path: '/thong-bao/gui',
    roles: null,
    permission: 'notification_broadcasts.create',
  },
  {
    key: 'thong-bao-da-gui',
    label: 'Thông báo đã gửi',
    description: 'Lịch sử thông báo thủ công đã gửi + tiến độ đọc/chưa đọc',
    icon: <HistoryOutlined />,
    path: '/thong-bao/da-gui',
    roles: null,
    permission: 'notification_broadcasts.view',
  },
  {
    key: 'huong-dan',
    label: 'Hướng dẫn sử dụng',
    description: 'Tài liệu hướng dẫn dùng hệ thống, hiển thị theo vai trò của bạn',
    icon: <ReadOutlined />,
    path: '/huong-dan',
    // Mọi role đăng nhập đều xem được (BE GET /guides chỉ dùng JwtAuthGuard, tự lọc theo role).
    // Quyền QUẢN TRỊ (`guides.manage`) chỉ gate nút Tạo/Sửa/Xoá trong trang, không gate cả mục menu.
    roles: null,
  },
  {
    key: 'profile',
    label: 'Profile',
    description: 'Fanpage/Group phụ trách của bản thân',
    icon: <ProfileOutlined />,
    path: '/profile',
    roles: null,
  },
  {
    key: 'cai-dat',
    label: 'Cài đặt',
    description: 'Giao diện riêng của bạn: màu chủ đạo, font chữ, Sáng/Tối, sắp xếp & nhóm Sidebar',
    icon: <SettingOutlined />,
    path: '/cai-dat',
    // Cài đặt CÁ NHÂN - ai đăng nhập cũng dùng được (BE: /me/preferences chỉ cần JWT, không gắn permission).
    roles: null,
  },
  {
    key: 'nhom-toi-quan-ly',
    label: 'Nhóm tôi quản lý',
    description: 'Các nhóm liên kết bạn là quản lý chính/phụ',
    icon: <UsergroupAddOutlined />,
    path: '/nhom-toi-quan-ly',
    // ⚠️ FIX BUG THẬT (báo qua ảnh chụp 2026-09-11): trước đây `roles: null`
    // không có `permission` -> hiện với MỌI role bất kể Admin đã tắt hết
    // quyền khác. Permission MỚI `link_groups.my_managed` (KHÔNG dùng chung
    // `link_groups.view` của trang CRUD `/nhom-lien-ket` - khác mục đích, xem
    // migration AddLinkGroupsMyManagedPermission1781600000000).
    roles: null,
    permission: 'link_groups.my_managed',
  },
  {
    key: 'reports',
    label: 'Báo cáo doanh số',
    description: 'Doanh thu và data khách hàng theo Cá nhân/Phòng ban/Tổng tất cả',
    icon: <BarChartOutlined />,
    path: '/reports',
    // Khớp @RequirePermission('reports.view') ở reports.controller.ts (rà
    // soát permission UI - trước đây để `roles: null` với lý do "mở cho mọi
    // role", nhưng giờ BE dùng permission động nên Admin có thể thu hồi
    // quyền này cho 1 role bất kỳ qua trang Phân quyền - phải theo dõi đúng).
    roles: null,
    permission: 'reports.view',
  },
  {
    key: 'duyet-phep',
    label: 'Duyệt phép',
    description: 'Duyệt/từ chối đơn nghỉ phép của nhân viên',
    icon: <CheckCircleOutlined />,
    path: '/duyet-phep',
    // ⚠️ FIX BUG THẬT (rà soát permission 2026-09): trang này cho vào nếu
    // có leave_requests.view HOẶC leave_requests.approve (xem chính logic
    // trong duyet-phep/page.tsx: `if (!canView && !canApprove) redirect`) -
    // trước đây chỉ check `.view`, khiến 1 role CHỈ có `.approve` (không có
    // `.view`) bị ẩn nhầm khỏi sidebar dù trang thực sự cho vào được. Khớp
    // đúng `useSidebarBadgeCounts.ts` (dùng `.approve` cho badge số đơn chờ
    // duyệt của mục này) - xác nhận `.approve` cũng là quyền hợp lệ ở đây.
    roles: null,
    permission: ['leave_requests.view', 'leave_requests.approve'],
  },
  {
    key: 'audit-logs',
    label: 'Nhật ký hệ thống',
    description: 'Lịch sử thao tác toàn hệ thống',
    icon: <FileTextOutlined />,
    path: '/audit-logs',
    // Khớp @RequirePermission('audit.view') ở audit.controller.ts (rà soát
    // permission UI - trước đây `roles: ['admin','assistant']` tĩnh, BE đã
    // migrate hoàn toàn sang permission động từ lâu, nav-config quên theo).
    roles: null,
    permission: 'audit.view',
  },
  {
    key: 'security-activity',
    label: 'Hoạt động bảo mật',
    description: 'Đăng nhập sai, khoá tài khoản/IP, cấu hình bảo mật',
    icon: <SafetyOutlined />,
    path: '/security-activity',
    // Khớp @RequirePermission('audit.manage') ở security.controller.ts (events/summary/config).
    roles: null,
    permission: 'audit.manage',
  },
  {
    key: 'system-health',
    label: 'Sức khoẻ hệ thống',
    description: 'Dung lượng bảng, cron dọn dữ liệu, cache, phiên đăng nhập (chỉ Root Admin)',
    icon: <HeartOutlined />,
    path: '/system-health',
    // Khớp RootAdminGuard ở GET /system/health - KHÔNG dùng permission động (không cấp được qua trang Phân quyền).
    roles: ['admin'],
    rootAdminOnly: true,
  },
  {
    key: 'bao-cao-kpi-fanpage',
    label: 'Báo cáo KPI Fanpage',
    description: 'Số clip, view, like, bình luận của Page Facebook mỗi ngày (bot quét) và chấm Đạt/Chưa đạt KPI',
    icon: <LineChartOutlined />,
    path: '/bao-cao-kpi-fanpage',
    // Khớp @RequirePermission('fanpage_kpi.view') ở /fanpage-kpi/* (BE). Mặc định chỉ Admin, cấp thêm ở trang Phân quyền.
    roles: null,
    permission: 'fanpage_kpi.view',
  },
  {
    key: 'users',
    label: 'Nhân viên',
    description: 'Quản lý tài khoản, duyệt đăng ký mới',
    icon: <UserOutlined />,
    path: '/users',
    // Khớp @RequirePermission('users.view') ở users.controller.ts.
    roles: null,
    permission: 'users.view',
  },
  {
    key: 'phong-ban',
    label: 'Phòng ban',
    description: 'Danh sách phòng ban, gán Manager quản lý theo phòng ban',
    icon: <BankOutlined />,
    path: '/phong-ban',
    // Khớp @RequirePermission('departments.view') ở departments.controller.ts.
    roles: null,
    permission: 'departments.view',
  },
  {
    key: 'vi-tri',
    label: 'Vị trí',
    description: 'Quản lý Vị trí (Content, Editor, HR...) và cấu hình ẩn/hiện dữ liệu theo Vị trí',
    icon: <IdcardOutlined />,
    path: '/vi-tri',
    // Khớp @RequirePermission('positions.view') ở positions.controller.ts.
    roles: null,
    permission: 'positions.view',
  },
  {
    key: 'quan-ly-phu-trach',
    label: 'Quản lý phụ trách',
    description: 'Cấu hình danh sách nhân sự hợp lệ cho dropdown Sales/Marketing/Content phụ trách theo Phòng ban + Vị trí',
    icon: <UsergroupAddOutlined />,
    path: '/quan-ly-phu-trach',
    // Khớp @RequirePermission('assignment_groups.view') ở assignment-groups.controller.ts
    // (permission gộp `assignment_groups.manage` cũ đã tách nhỏ thành
    // view/create/update/delete - menu chỉ cần quyền xem trang).
    roles: null,
    permission: 'assignment_groups.view',
  },
  {
    key: 'quan-ly-loai-phep',
    label: 'Quản lý Loại phép',
    description: 'CRUD loại đơn nghỉ phép (thay ENUM cứng cũ) hiển thị trong dropdown "Loại phép"',
    icon: <TagOutlined />,
    path: '/quan-ly-loai-phep',
    // Khớp @RequirePermission('leave_types.view') ở leave-types.controller.ts
    // (seed ở migration CreateLeaveTypes1781500000000: mọi role đã đăng
    // nhập đều có sẵn) - mirror đúng pattern quan-ly-status-khach.
    roles: null,
    permission: 'leave_types.view',
  },
  {
    key: 'quan-ly-status-khach',
    label: 'Quản lý Status khách',
    description: 'CRUD trạng thái khách hàng (thay ENUM cứng cũ) hiển thị trong dropdown "Trạng thái"',
    icon: <FlagOutlined />,
    path: '/quan-ly-status-khach',
    // Khớp @RequirePermission('customer_statuses.view') ở
    // customer-statuses.controller.ts (seed ở migration
    // CreateCustomerStatuses1781400000000: mọi role đã đăng nhập đều có sẵn).
    roles: null,
    permission: 'customer_statuses.view',
  },
  {
    key: 'quan-ly-trang-thai-cong-viec',
    label: 'Quản lý Trạng thái công việc',
    description: 'CRUD trạng thái Công việc định kỳ (thay ENUM cứng) hiển thị trong dropdown "Trạng thái" - cấu hình luôn % rollup (Phase 2)',
    icon: <BgColorsOutlined />,
    path: '/quan-ly-trang-thai-cong-viec',
    // Khớp @RequirePermission('periodic_task_statuses.view')... thực chất
    // Controller CỐ Ý không gắn @RequirePermission trên GET (mọi user đăng
    // nhập đều gọi được để load dropdown) - permission này CHỈ dùng để FE
    // gate TRANG QUẢN LÝ (seed ở CreatePeriodicTaskStatuses1781900000000:
    // mọi role đã đăng nhập đều có sẵn `.view`, mirror quan-ly-status-khach).
    roles: null,
    permission: 'periodic_task_statuses.view',
  },
  {
    key: 'trash-can',
    label: 'Thùng rác',
    description: 'Khôi phục hoặc xoá vĩnh viễn khách hàng đã xoá',
    icon: <DeleteOutlined />,
    path: '/trash-can',
    // Khớp @RequirePermission('customers.trash_manage') ở customers.controller.ts
    // (3 endpoint GET trash/restore/hard-delete) - đổi từ `roles: ['admin']`
    // tĩnh sang permission động (rà soát permission UI).
    roles: null,
    permission: 'customers.trash_manage',
  },
  {
    key: 'nguon-media',
    label: 'Quản lý nguồn',
    description: 'Danh sách nguồn khách hàng (Facebook, TikTok...)',
    icon: <TagsOutlined />,
    path: '/nguon-media',
    // Khớp @RequirePermission('media_sources.view') ở media-sources.controller.ts.
    roles: null,
    permission: 'media_sources.view',
  },
  {
    key: 'nhom-lien-ket',
    label: 'Quản lý nhóm liên kết',
    description: 'Category và nhóm Zalo/FB/Threads...',
    icon: <ApartmentOutlined />,
    path: '/nhom-lien-ket',
    // Khớp @RequirePermission('link_groups.view') ở link-categories.controller.ts
    // + link-groups.controller.ts.
    roles: null,
    permission: 'link_groups.view',
  },
  {
    key: 'quan-ly-utm',
    label: 'Quản lý UTM',
    description: 'UTM bạn là quản lý chính/phụ, khách hàng theo UTM',
    icon: <LinkOutlined />,
    path: '/quan-ly-utm',
    // Khớp `utms.my_managed` (migration SeedUtmPermissions1785200000000) + route guard ở quan-ly-utm/page.tsx.
    roles: null,
    permission: 'utms.my_managed',
    // UTM gắn với khách hàng: role không xem được khách hàng thì KHÔNG hiện mục UTM.
    // Khớp route guard ở quan-ly-utm/page.tsx (cùng đòi customers.view).
    requireAll: ['customers.view'],
  },
  {
    key: 'fanpage',
    label: 'Quản lý Fanpage',
    description: 'Page của bạn, bài đăng và ghi chú tiến trình',
    icon: <GlobalOutlined />,
    path: '/fanpage',
    // Khớp @RequirePermission('fanpages.view') ở fanpages.controller.ts + route guard ở fanpage/page.tsx.
    roles: null,
    permission: 'fanpages.view',
  },
  {
    key: 'attendance-device',
    label: 'Máy chấm công',
    description: 'Mapping nhân viên, bảng chấm công, log',
    icon: <ClockCircleOutlined />,
    path: '/attendance-device',
    roles: null,
    permission: 'attendance.view',
  },
  {
    key: 'invalid-data-report',
    label: 'Báo cáo data lỗi',
    description: 'Khách hàng bị nhập liệu sai/thiếu thông tin',
    icon: <WarningOutlined />,
    path: '/customers/reports/invalid-data',
    // Khớp @RequirePermission('customers.invalid_report') ở customers.controller.ts.
    roles: null,
    permission: 'customers.invalid_report',
  },
  {
    key: 'phan-quyen',
    label: 'Phân quyền',
    description: 'Tạo Role tuỳ chỉnh, chỉnh ma trận quyền theo permission',
    icon: <CrownOutlined />,
    path: '/phan-quyen',
    // ⚠️ Mục DUY NHẤT dùng `permission` động thay vì `roles` tĩnh - đây
    // CHÍNH LÀ mục "Admin tự tuỳ chỉnh phân quyền" nên tự nó cũng phải tuân
    // thủ đúng nguyên tắc mà nó quản lý: hiện/ẩn theo permission THẬT
    // (`roles.view`) do PermissionGuard enforce ở BE (roles.controller.ts),
    // không hardcode danh sách role ở đây. Nếu sau này Admin gán "roles.view"
    // cho 1 role tuỳ chỉnh, mục này tự hiện ra - không cần sửa code.
    roles: null,
    permission: 'roles.view',
  },
  {
    key: 'storage-img',
    label: 'Quản lý lưu trữ ảnh',
    description: 'Dung lượng B2 (avatars/đính kèm nghỉ phép/thư viện ảnh chung)',
    icon: <CloudServerOutlined />,
    path: '/storage-img',
    // Khớp @RequirePermission('storage.view') ở storage.controller.ts
    // (migration 1780100000000-AddStorageManagementPermissions.ts - mặc
    // định chỉ role admin có sẵn).
    roles: null,
    permission: 'storage.view',
  },
];

/**
 * @param role role hiện tại (dùng cho các mục CHƯA migrate, field `roles` tĩnh).
 * @param can hàm kiểm tra permission động từ `useMyPermissions()` - dùng cho
 * các mục ĐÃ khai báo `permission` (xem giải thích ở field đó). Optional để
 * không phá vỡ chỗ gọi cũ chưa kịp truyền vào - khi đó mục nào có
 * `permission` sẽ mặc định ẨN (an toàn - "không biết thì không hiện", tránh
 * lộ mục ra trong lúc `useMyPermissions()` đang loading).
 */
export const getVisibleNavItems = (
  role: string | undefined,
  can?: (permissionKey: string) => boolean,
  isRootAdmin?: boolean,
) =>
  NAV_ITEMS.filter((item) => {
    // P8: mục chỉ-Root-Admin - hardcode role + cờ, bỏ qua mọi logic permission bên dưới.
    if (item.rootAdminOnly) return role === 'admin' && isRootAdmin === true;
    // Guard AND bổ sung: thiếu bất kỳ key nào (hoặc không có can()) -> ẩn.
    if (item.requireAll && !item.requireAll.every((key) => !!can?.(key))) return false;
    if (!item.permission) return !item.roles || item.roles.includes(role || '');
    const keys = Array.isArray(item.permission) ? item.permission : [item.permission];
    // OR: chỉ cần CÓ ÍT NHẤT 1 trong các key - khớp đúng cách trang đích tự
    // kiểm tra quyền vào trang (xem giải thích ở field `permission` trên).
    return keys.some((key) => !!can?.(key));
  });