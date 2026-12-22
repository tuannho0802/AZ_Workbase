'use client';

import { useEffect, useState, useMemo, useRef, Suspense } from 'react';
import { Table, Card, App, Button, Space, Typography, Tooltip, Divider, Collapse, Pagination, Grid, Popconfirm, Select } from 'antd';
import { Tag } from '@/components/common/ThemedTag';
import { UploadOutlined, DownloadOutlined, UsergroupAddOutlined, ReloadOutlined, PlusOutlined, InfoCircleOutlined, DeleteOutlined, SwapOutlined } from '@ant-design/icons';
import type { ColumnsType, TablePaginationConfig } from 'antd/es/table';
import type { FilterValue, SorterResult } from 'antd/es/table/interface';
import { useSearchParams, usePathname } from 'next/navigation';
import { customersApi } from '@/lib/api/customers.api';
import { Customer, CustomerStats, RecentNote } from '@/lib/types/customer.types';
import { useAuthStore } from '@/lib/stores/auth.store';
import { ImportExcelModal } from '@/components/customers/ImportExcelModal';
import { ExportCustomersModal } from '@/components/customers/ExportCustomersModal';
import { BulkAssignModal } from '@/components/customers/BulkAssignModal';
import { BulkStatusModal } from '@/components/customers/BulkStatusModal';
import { CustomerForm } from '@/components/customers/CustomerForm';
import { StatsCards } from '@/components/customers/StatsCards';
import { CustomerPeriodStats, PeriodPicker, formatPeriodLabel, formatPeriodRange, type PeriodSelection } from '@/components/customers/CustomerPeriodStats';
import { CustomerDetailDrawer } from '@/components/customers/CustomerDetailDrawer';
import { StatModals } from '@/components/customers/StatModals';
import { WithdrawalStatModals } from '@/components/customers/WithdrawalStatModals';
import { useCustomersToday, useCustomersByStatus, useAllDepositsStats, useAllWithdrawalsStats, useCustomerPeriodStats } from '@/lib/hooks/useCustomerStats';
import { useCustomers } from '@/lib/hooks/useCustomers';
import { useDebounce } from '@/lib/hooks/useDebounce';
import { fetchUsersForSelect } from '@/lib/hooks/useUsers';
import { useQueryClient } from '@tanstack/react-query';
import { useMyPermissions } from '@/lib/hooks/useMyPermissions';
import { useMyHiddenElements } from '@/lib/hooks/useUiVisibility';
import { useAssignmentGroupUsers } from '@/lib/hooks/useAssignmentGroups';
import dayjs from 'dayjs';
import { CustomerFilters } from '@/components/customers/CustomerFilters';
import { SourceTag } from '@/components/customers/SourceTag';
import { CustomerStatusSelect } from '@/components/customers/CustomerStatusSelect';
import { StatusTag } from '@/components/customers/StatusTag';
import { UtmTag } from '@/components/utms/UtmTag';
import { renderSalesTag, renderMarketingTag, renderJoinedGroupsTag } from '@/components/customers/CustomerCells';
import { themeText } from '@/lib/user-settings/themed-colors';
import { scrollXOf } from '@/lib/utils/table-scroll';

const { Text } = Typography;


// Cột "Ghi chú gần nhất": `record.recentNotes` do BE trả sẵn (tối đa 5,
// mới nhất trước - batch fetch trong findAll(), không N+1). `count` là số
// lượng note (3 hoặc 5) NGƯỜI DÙNG chọn hiển thị trong tooltip - cắt bớt ở
// FE từ mảng tối đa 5 note đã có sẵn, KHÔNG gọi lại API khi đổi lựa chọn.
// Ô hiển thị trong bảng chỉ show note MỚI NHẤT (dạng "Tên: Nội dung
// (ngày/tháng/năm)"), cắt ngắn còn ~20 ký tự bằng JS (KHÔNG dùng CSS
// text-overflow:ellipsis nữa - xem `truncateAtWordBoundary` bên dưới); hover
// vào để xem đủ `count` note gần nhất qua Tooltip (nội dung đầy đủ, không cắt).
const formatRecentNoteLine = (note: RecentNote) =>
  `${note.createdByName || 'Không xác định'}: ${note.note} (${dayjs(note.createdAt).format('D/M/YY')})`;

// ⚠️ MỚI (2026-09-10, fix UI cột "Ghi chú gần nhất") - trước đây cắt ngắn
// bằng CSS `text-overflow: ellipsis`, cắt CỨNG theo bề rộng pixel của ô nên
// hay lòi ra nửa từ cuối dòng (vd "...thà" thay vì "...thành"), tuỳ độ rộng
// màn hình/font. Hàm này cắt CHỦ ĐỘNG ở tầng JS theo SỐ KÝ TỰ (~20), và nếu
// điểm cắt rơi vào GIỮA 1 từ thì LÙI LẠI đến hết từ liền trước đó (khoảng
// trắng gần nhất) rồi mới thêm "..." - đảm bảo không bao giờ hiển thị 1 từ
// bị cụt (yêu cầu tường minh từ chủ dự án: "Khách hàng đã chốt đơn thà..."
// SAI, phải là "Khách hàng đã chốt đơn thành..." - luôn hết chữ trước khi
// cắt). Trường hợp ký tự thứ `maxLength` NGAY SAU 1 từ vừa hết (đúng ranh
// giới khoảng trắng) thì không cần lùi gì cả.
export const truncateAtWordBoundary = (text: string, maxLength = 20): string => {
  if (text.length <= maxLength) return text;

  const cut = text.slice(0, maxLength);
  // Ký tự ngay SAU điểm cắt không phải khoảng trắng -> đang cắt giữa chừng
  // 1 từ -> lùi về khoảng trắng gần nhất TRONG PHẠM VI đã cắt để bỏ hẳn từ
  // dở đó, chỉ giữ lại các từ đã trọn vẹn.
  const cuttingMidWord = text[maxLength] !== ' ';
  const safeCut = cuttingMidWord ? cut.slice(0, cut.lastIndexOf(' ')) : cut;

  // Trường hợp hiếm: 1 từ ĐẦU TIÊN đã dài hơn maxLength (không có khoảng
  // trắng nào để lùi về, vd URL/số điện thoại dính liền) - đành cắt cứng
  // theo đúng maxLength, không còn cách nào khác để tránh tràn ô.
  const finalText = safeCut.trim().length > 0 ? safeCut.trimEnd() : cut;
  return `${finalText}...`;
};

const renderRecentNotesCell = (record: Customer, count: number) => {
  const allNotes = record.recentNotes || [];
  if (allNotes.length === 0) {
    return <span style={{ color: '#bbb', fontStyle: 'italic', fontSize: '11px' }}>Chưa có ghi chú</span>;
  }

  const visibleNotes = allNotes.slice(0, count);
  const fullLatestLine = formatRecentNoteLine(visibleNotes[0]);
  const latestLine = truncateAtWordBoundary(fullLatestLine, 20);

  const tooltipContent = (
    <div style={{ minWidth: 220, maxWidth: 320, fontSize: 12 }}>
      {visibleNotes.map((n, idx) => (
        <div key={n.id} style={idx < visibleNotes.length - 1 ? { marginBottom: 8 } : undefined}>
          <strong>{n.createdByName || 'Không xác định'}:</strong> {n.note}
          <br />
          <span style={{ fontSize: 10, color: 'rgba(255,255,255,0.65)' }}>
            {dayjs(n.createdAt).format('HH:mm DD/MM/YYYY')}
          </span>
        </div>
      ))}
    </div>
  );

  return (
    <Tooltip title={tooltipContent} mouseEnterDelay={0.3}>
      <div
        style={{
          maxWidth: '100%',
          overflow: 'hidden',
          whiteSpace: 'nowrap',
          cursor: 'help',
          fontSize: 12,
        }}
      >
        {latestLine}
      </div>
    </Tooltip>
  );
};

const CustomerMobileCard = ({ 
  record, 
  index, 
  page, 
  pageSize, 
  onRowClick,
  canDelete,
  onDelete,
  focusClassName,
}: { 
  record: Customer; 
  index: number; 
  page: number; 
  pageSize: number; 
  onRowClick: (id: number) => void; 
  canDelete: boolean;
  onDelete: (id: number) => void | Promise<void>;
  /** Highlight "mục tiêu" khi tới từ thông báo (xem `notif-focus-*` ở globals.css). */
  focusClassName?: string;
  }) => {
  return (
  <Card
    size="small"
    variant="outlined"
    className={focusClassName}
      data-row-key={record.id}
    style={{ marginBottom: 8, cursor: 'pointer' }}
    onClick={() => onRowClick(record.id)}
  >
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
      <Space size={4}>
        <Text type="secondary" style={{ fontSize: 11 }}>#{(page - 1) * pageSize + index + 1}</Text>
        <Text strong style={{ color: '#1890ff' }}>{record.name}</Text>
      </Space>
        <StatusTag code={record.status} />
    </div>
    <div style={{ display: 'flex', gap: 12, marginBottom: 4, fontSize: 12, color: themeText('#555') }}>
      <span>📞 {record.phone || 'Chưa có SĐT'}</span>
      <span>📅 {dayjs(record.inputDate).format('DD/MM/YY')}</span>
    </div>
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 4 }}>
      <Space size={4} wrap>
        <SourceTag source={record.source} />
          {renderSalesTag(record)}
          {renderMarketingTag(record)}
      </Space>
    </div>
    {(record.utm || record.campaign) && (
      <div style={{ marginBottom: 4 }}>
        <Text type="secondary" style={{ fontSize: 11 }}>UTM: </Text>
        {record.utm ? (
          <UtmTag name={record.utm.name} color={record.utm.color} />
        ) : (
          <Text type="secondary" style={{ fontSize: 11 }} ellipsis={{ tooltip: record.campaign }}>{record.campaign}</Text>
        )}
      </div>
    )}
    <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: 4 }}>
      <div>
        {canDelete && (
          <Popconfirm
            title="Xóa khách hàng"
            description="Bạn có chắc chắn muốn xóa khách hàng này?"
            onConfirm={(e) => {
              e?.stopPropagation();
              return onDelete(record.id);
            }}
            onCancel={(e) => e?.stopPropagation()}
            okText="Xóa"
            cancelText="Hủy"
            okButtonProps={{ danger: true }}
          >
            <Button
              type="text"
              danger
              icon={<DeleteOutlined />}
              onClick={(e) => e.stopPropagation()}
              size="small"
              title="Xóa khách hàng"
            />
          </Popconfirm>
        )}
      </div>
      <Text strong style={{ color: Number(record.totalDeposit30Days) > 0 ? '#52c41a' : '#bfbfbf', fontSize: 13 }}>
        ${(Number(record.totalDeposit30Days) || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
      </Text>
    </div>
  </Card>
)};

const { useBreakpoint } = Grid;

// ⚠️ Đổi tên function chính từ export default -> nội bộ, để bọc Suspense bên
// ngoài (bắt buộc với useSearchParams() trong Next.js App Router, nếu không
// `next build` sẽ báo lỗi "useSearchParams() should be wrapped in a suspense
// boundary" và build production trên Vercel sẽ fail).
function CustomersPageContent() {
  const screens = useBreakpoint();
  const isLaptop = !!(screens.md && !screens.xl); // 768px - 1279px

  const [isMobile, setIsMobile] = useState(false);

  // ⚠️ Thanh cuộn ngang nhân bản ở phía trên bảng khách hàng: Ant Table chỉ
  // có 1 thanh cuộn ngang ở dưới cùng bảng, gây bất tiện khi bảng dài phải
  // kéo xuống cuối mới cuộn được. Tạo 1 div giả overflow-x:auto phía trên,
  // đồng bộ scrollLeft 2 chiều với `.ant-table-content` (container cuộn
  // ngang thật của antd khi chỉ set scroll.x, không set scroll.y).
  const tableWrapperRef = useRef<HTMLDivElement>(null);
  const topScrollRef = useRef<HTMLDivElement>(null);
  const [tableScrollWidth, setTableScrollWidth] = useState(0);
  const isSyncingScrollRef = useRef(false);
  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < 768);
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const { message } = App.useApp();
  
  const { user } = useAuthStore();
  const { can } = useMyPermissions();
  // ⚠️ FIX BUG THẬT (rà soát Vị trí 2026-09-10): trang này CHƯA BAO GIỜ gọi
  // useMyHiddenElements('customers') - Admin cấu hình ẩn
  // field:sales_assignment/field:marketing_assignment cho 1 Position (vd
  // "Content") qua trang /vi-tri KHÔNG có tác dụng gì ở đây: cột "Sales
  // (Chính + Phụ)"/"Marketing" và 2 dropdown filter "Sales (Phòng Kinh
  // Doanh)"/"Marketing (Phòng Marketing)" vẫn luôn hiện, dù BE đã strip
  // đúng field khỏi response (`stripHiddenCustomerFields`) - vì cột/filter
  // UI không phụ thuộc vào dữ liệu customer có field đó hay không, chúng là
  // control độc lập luôn render cứng.
  const { hiddenKeys } = useMyHiddenElements('customers');
  const hideSalesField = hiddenKeys.includes('field:sales_assignment');
  const hideMarketingField = hiddenKeys.includes('field:marketing_assignment');
  // ⚠️ FIX BUG THẬT: thẻ "Tổng nạp (30 ngày, USD)" (StatsCards.tsx) và cột
  // "Nạp tiền" ở bảng dưới đây trước đây LUÔN render cứng - Admin ẩn
  // `tab:deposits` cho 1 Position (vd "Content") qua /vi-tri không có tác
  // dụng gì ở đây, dù CustomerDetailDrawer đã ẩn đúng tab "Lịch sử nạp tiền
  // (FTD)". Cả 3 chỗ cùng hiển thị 1 loại dữ liệu (FTD) nên phải ẩn đồng bộ.
  const hideDepositsTab = hiddenKeys.includes('tab:deposits');
  // [W4] 2 thẻ "Đã rút"/"Nạp thực" ẩn khi tab:withdrawals bị ẩn (hoặc tab:deposits - xem StatsCards.hideFinance).
  const hideWithdrawalsTab = hiddenKeys.includes('tab:withdrawals');
  const [selectedRowKeys, setSelectedRowKeys] = useState<React.Key[]>([]);
  const [isBulkStatusOpen, setIsBulkStatusOpen] = useState(false);
  const [isImportOpen, setIsImportOpen] = useState(false);
  // ⚠️ MỚI (2026-09-23, yêu cầu tường minh): nút "Xuất Excel" trước đây bấm
  // là xuất NGAY theo đúng filter đang áp trên bảng - giờ đổi thành mở 1
  // Modal riêng (ExportCustomersModal) cho phép chọn LẠI bộ filter cho file
  // xuất, chỉ tự điền sẵn (sync) từ filter của trang khi trang ĐANG lọc ít
  // nhất 1 tiêu chí - xem JSDoc `pageFilters` ở ExportCustomersModal.tsx.
  const [isExportOpen, setIsExportOpen] = useState(false);
  const [isAssignOpen, setIsAssignOpen] = useState(false);
  const [isCreateOpen, setIsCreateOpen] = useState(false);
  const [stats, setStats] = useState<CustomerStats | null>(null);
  const [statsLoading, setStatsLoading] = useState(false);
  const [selectedCustomerId, setSelectedCustomerId] = useState<number | null>(null);

  // ── FIX BUG THẬT: mở drawer chi tiết khi được điều hướng từ trang khác ──
  // (vd /chia-data -> router.push(`/customers?id=${record.id}`)) - trước đây
  // trang này hoàn toàn KHÔNG đọc query param `id`, nên người dùng bấm vào
  // tên khách hàng ở /chia-data chỉ bị đưa về danh sách trống trơn, không hề
  // thấy drawer/tab "Gán data" + nút Sửa/Thu hồi nào - đây chính là lý do
  // "UI chưa có nút để thao tác" dù code các nút đó đã viết xong và đúng.
  const searchParams = useSearchParams();
  const pathname = usePathname();

  // ── Highlight "mục tiêu" khi tới từ thông báo (bổ trợ thêm cho việc chỉ
  // mở Drawer) - PLAN_NOTIFICATION_SYSTEM.md mục 7.5: nhấp nháy 3 lần rồi
  // giữ viền cam cho tới khi người dùng bấm sang hàng KHÁC hoặc rời trang.
  // ⚠️ ĐỔI (2026-09-22, yêu cầu tường minh): "đóng Drawer" KHÔNG còn xoá
  // highlight - đóng Drawer để nhìn lại cả bảng vẫn thấy đúng hàng đang tô
  // sáng, mở lại Drawer đúng khách đó cũng không mất. Xem `onClose` của
  // `CustomerDetailDrawer` bên dưới - không còn gọi `clearFocus()`.
  // `focusPhase` chạy độc lập với việc mở Drawer (vẫn tô sáng đúng hàng kể
  // cả khi người dùng đóng Drawer ngay).
  const [focusedCustomerId, setFocusedCustomerId] = useState<number | null>(null);
  const [focusPhase, setFocusPhase] = useState<'flash' | 'marked' | null>(null);

  const clearFocus = () => {
    setFocusedCustomerId(null);
    setFocusPhase(null);
  };

  useEffect(() => {
    const idParam = searchParams.get('id');
    if (idParam) {
      const parsedId = Number(idParam);
      if (!Number.isNaN(parsedId)) {
        setSelectedCustomerId(parsedId);
        // ⚠️ FIX BUG THẬT (2026-09-22): trước đây chỉ set state highlight mà
        // KHÔNG BAO GIỜ gọi setIsDrawerOpen(true) - dù comment phía trên nói rõ
        // mục đích effect này là "mở drawer chi tiết khi được điều hướng từ
        // trang khác". Hệ quả: bấm 1 thông báo / 1 dòng Nhật ký hệ thống
        // (audit-logs) / 1 tên khách ở "/chia-data" chỉ đổi URL thành
        // `/customers?id=X` rồi router.replace về `/customers` NGAY LẬP TỨC mà
        // không có gì xảy ra trên UI - cả 3 nơi gọi đều dùng chung route này
        // (xem `resolve-link.ts`, `audit-logs/page.tsx`, `chia-data/page.tsx`).
        setIsDrawerOpen(true);
        setFocusedCustomerId(parsedId);
        setFocusPhase('flash');

        // ⚠️ FIX BUG THẬT (khách nằm từ trang 2 trở đi không được định vị):
        // trước đây chỉ mở Drawer, bảng vẫn ở `page=1` nên hàng của khách
        // không có trong dữ liệu đang hiển thị -> effect cuộn/highlight bên
        // dưới bỏ qua (`customers.some(...)` = false) và không có gì chuyển
        // bảng sang đúng trang. Hỏi BE khách đang ở trang nào (cùng bộ lọc +
        // sắp xếp + phân quyền với bảng) rồi nhảy tới trang đó. Nếu khách bị
        // bộ lọc hiện tại loại mất (vd đang lọc trạng thái khác) -> xoá bộ
        // lọc, định vị lại trên toàn danh sách.
        const baseParams = {
          limit: pageSize,
          sortField,
          sortOrder,
        };
        const currentFilters = {
          search: debouncedSearch || undefined,
          source,
          status,
          salesUserId,
          marketingUserId,
          creatorId,
          dateFrom: dateFrom?.format('YYYY-MM-DD'),
          dateTo: dateTo?.format('YYYY-MM-DD'),
          joinedGroups,
          groupId,
          utmId,
          depositStatus,
        };
        (async () => {
          try {
            let located = await customersApi.locateInList(parsedId, { ...baseParams, ...currentFilters });
            if (!located.found) {
              const hasFilter = Object.values(currentFilters).some((v) => v !== undefined);
              if (hasFilter) {
                setSearchText('');
                setSource(undefined);
                setStatus(undefined);
                setSalesUserId(undefined);
                setMarketingUserId(undefined);
                setCreatorId(undefined);
                setDateFrom(null);
                setDateTo(null);
                setJoinedGroups(undefined);
                setGroupId(undefined);
                setUtmId(undefined);
                setDepositStatus(undefined);
                located = await customersApi.locateInList(parsedId, baseParams);
              }
            }
            if (located.found) setPage(located.page);
          } catch {
            // Lỗi định vị không chặn Drawer - người dùng vẫn xem được chi tiết,
            // chỉ là bảng không tự nhảy tới trang chứa khách.
          }
        })();
      }
      // Xoá param khỏi URL sau khi đã dùng xong - tránh việc bấm "Làm mới"
      // trang hoặc back/forward lại tự mở nhầm đúng khách hàng đó lần nữa.
      // ⚠️ FIX BUG THẬT (URL kẹt ở `/customers?id=X` kể cả sau F5 - báo cáo
      // qua ảnh chụp màn hình): `router.replace(pathname)` của Next.js App
      // Router có known-issue khi pathname đích TRÙNG pathname hiện tại (chỉ
      // khác query) - Next.js đôi khi coi đây là "soft navigation" và không
      // cập nhật lại thanh địa chỉ trình duyệt dù state nội bộ (searchParams)
      // đã đổi, nhất là ngay sau khi vừa F5 (route vừa mount, router cache
      // chưa ổn định). Gọi thẳng History API (`window.history.replaceState`)
      // thay vì qua `router.replace()` - không phụ thuộc route-segment cache
      // của Next, sửa URL trên thanh địa chỉ NGAY LẬP TỨC và đồng bộ 100% với
      // logic xoá param đang có (không đổi hành vi nào khác của effect này).
      window.history.replaceState(null, '', pathname);
    }
    // ⚠️ Phụ thuộc `searchParams` (trước đây `[]`, chỉ chạy lúc mount): bấm 1
    // thông báo khi ĐANG đứng sẵn ở /customers chỉ đổi query, không remount
    // trang - effect cũ không chạy lại nên Drawer không mở. Sau `replace(pathname)`
    // effect chạy lại 1 lần với `id` rỗng → no-op.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  // Nhấp nháy 0.8s × 3 = 2.4s rồi chuyển sang giữ viền (`marked`) tới khi
  // người dùng tự bỏ (bấm hàng khác / đóng Drawer - xem `clearFocus`).
  useEffect(() => {
    if (focusPhase !== 'flash') return;
    const timer = setTimeout(() => setFocusPhase('marked'), 2400);
    return () => clearTimeout(timer);
  }, [focusPhase, focusedCustomerId]);

  const [isDrawerOpen, setIsDrawerOpen] = useState(false);

  // Search & Filter States
  const [searchText, setSearchText] = useState('');
  const debouncedSearch = useDebounce(searchText, 500);
  const [source, setSource] = useState<string | undefined>(undefined);
  const [status, setStatus] = useState<string | undefined>(undefined);
  const [salesUserId, setSalesUserId] = useState<number | undefined>(undefined);
  const [marketingUserId, setMarketingUserId] = useState<number | undefined>(undefined);
  // "Người nhập Data" - tách riêng khỏi marketingUserId vì người nhập data
  // thực tế có thể ở phòng ban khác Marketing (xem CustomerFilters.tsx).
  const [creatorId, setCreatorId] = useState<number | undefined>(undefined);
  const [dateFrom, setDateFrom] = useState<dayjs.Dayjs | null>(null);
  const [dateTo, setDateTo] = useState<dayjs.Dayjs | null>(null);
  const [joinedGroups, setJoinedGroups] = useState<'joined' | 'not_joined' | undefined>(undefined);
  // DEP-FILTER-01: lọc khách Đã nạp (có ít nhất 1 phiếu nạp) / Chưa nạp lần nào.
  const [depositStatus, setDepositStatus] = useState<'deposited' | 'not_deposited' | undefined>(undefined);
  // Lọc CỤ THỂ 1 nhóm liên kết (link_groups.id) - kết hợp với joinedGroups.
  const [groupId, setGroupId] = useState<number | undefined>(undefined);
  // Lọc theo UTM (utms.id) - đi cùng groupId ở mọi nơi build filter (list, stats, export, URL).
  const [utmId, setUtmId] = useState<number | undefined>(undefined);
  // Số ghi chú gần nhất hiển thị trong tooltip cột "Ghi chú gần nhất" - BE
  // luôn trả tối đa 5 (MAX_RECENT_NOTES ở customers.service.ts), FE cho
  // người dùng CHỌN xem 3 hay 5 trong số đó (cắt bớt ở đây, không gọi lại
  // API khi đổi lựa chọn này).
  const [recentNotesCount, setRecentNotesCount] = useState<3 | 5>(3);
  // ⚠️ FIX BUG THẬT: mặc định trước đây sort theo `createdAt` (thời điểm
  // RECORD được ghi vào DB - vd lúc Import Excel hàng loạt) trong khi cột
  // hiển thị trên bảng là "Ngày nhập" (`inputDate` - ngày khách được NHẬP
  // liệu, do Sales/Marketing tự điền, có thể là ngày TRONG QUÁ KHỨ so với
  // lúc import). 2 giá trị này lệch nhau -> mặc định F5 vào trang, cột
  // "Ngày nhập" hiển thị KHÔNG theo thứ tự giảm dần thật (nhìn như xáo
  // trộn ngẫu nhiên). Đổi default sort đúng theo cột đang hiển thị.
  const [sortField, setSortField] = useState<string>('inputDate');
  const [sortOrder, setSortOrder] = useState<'ASC' | 'DESC'>('DESC');

  // States for interactive stats
  const [modalType, setModalType] = useState<'today' | 'status' | 'deposit' | 'withdrawal' | 'net' | null>(null);
  // Kỳ thống kê DÙNG CHUNG cho khối "theo giai đoạn", 3 thẻ tiền và Modal của chúng (cùng 1 query -> số luôn khớp).
  const [periodSelection, setPeriodSelection] = useState<PeriodSelection>({ period: 'month', anchor: dayjs() });
  const { data: periodData, isLoading: periodLoading } = useCustomerPeriodStats(
    periodSelection.period,
    periodSelection.anchor.format('YYYY-MM-DD'),
  );
  const [depositSortBy, setDepositSortBy] = useState<string>('depositDate');
  const [depositSortOrder, setDepositSortOrder] = useState<'ASC' | 'DESC'>('DESC');
  const [dateRange, setDateRange] = useState<[dayjs.Dayjs | null, dayjs.Dayjs | null] | null>(null);
  
  // ✅ Labels for Deposit Column Header
  const depositRangeForColumnLabel = useMemo(() => {
    if (dateFrom && dateTo) {
      return `${dateFrom.format('DD/MM/YY')} → ${dateTo.format('DD/MM/YY')}`;
    }
    return '30 ngày gần nhất';
  }, [dateFrom, dateTo]);

  // STATS-SYNC-01: kỳ dùng chung cho MỌI thẻ phía trên + Modal của chúng (Khách mới / Chốt / Nạp / Rút / Nạp thực).
  const statsWindow = periodData ? { from: periodData.period.from, to: periodData.period.to } : undefined;
  const statsPeriodLabel = periodData ? formatPeriodLabel(periodData.period) : undefined;
  const statsPeriodRange = periodData ? formatPeriodRange(periodData.period) : undefined;
  const { data: todayData, isLoading: todayLoading } = useCustomersToday(modalType === 'today' && !!statsWindow, statsWindow);
  const { data: statusData, isLoading: statusLoadingDetailed } = useCustomersByStatus(modalType === 'status' && !!statsWindow, statsWindow);
  const { data: depositData, isLoading: depositLoadingdetailed } = useAllDepositsStats(
    modalType === 'deposit',
    {
      startDate: dateRange?.[0]?.format('YYYY-MM-DD'),
      endDate: dateRange?.[1]?.format('YYYY-MM-DD'),
      sortBy: depositSortBy,
      sortOrder: depositSortOrder,
    }
  );

  // Modal "Đã rút" / "Nạp thực" (Nạp thực cần cả 2 danh sách nạp + rút).
  const moneyRangeParams = {
    startDate: dateRange?.[0]?.format('YYYY-MM-DD'),
    endDate: dateRange?.[1]?.format('YYYY-MM-DD'),
  };
  const { data: withdrawalData, isLoading: withdrawalLoading } = useAllWithdrawalsStats(
    modalType === 'withdrawal' || modalType === 'net',
    moneyRangeParams,
  );
  const { data: netDepositData, isLoading: netDepositLoading } = useAllDepositsStats(modalType === 'net', moneyRangeParams);

  const { data: customersResponse, isLoading: loading, refetch: refetchCustomers } = useCustomers({
    page,
    limit: pageSize,
    search: debouncedSearch,
    source,
    status,
    salesUserId,
    marketingUserId,
    creatorId,
    sortField,
    sortOrder,
    dateFrom: dateFrom?.format('YYYY-MM-DD'),
    dateTo: dateTo?.format('YYYY-MM-DD'),
    joinedGroups,
    groupId,
    utmId,
    depositStatus,
  });

  const customers = customersResponse?.data || [];
  const total = customersResponse?.total || 0;

  // ⚠️ FIX BUG THẬT (2026-09-22, bổ sung cho phần "mở Drawer" ở trên): Drawer
  // chi tiết che gần hết bảng, nên nếu chỉ set `focusPhase`/`rowClassName` mà
  // không cuộn hàng vào tầm nhìn thì khi người dùng ĐÓNG Drawer ra, hàng được
  // tô sáng (viền cam `notif-focus-marked`) có thể đang nằm ngoài khung nhìn
  // hiện tại (dưới nhiều hàng khác, hoặc bảng đã cuộn dọc theo trang) -> nhìn
  // như "vẫn chưa có highlight" dù state đã đúng. Theo đúng PLAN_NOTIFICATION_
  // SYSTEM.md §7.5: "dữ liệu tải xong → tìm [data-row-key] → scrollIntoView".
  useEffect(() => {
    if (!focusedCustomerId || loading) return;
    if (!customers.some((c) => c.id === focusedCustomerId)) return;
    const el = document.querySelector(`[data-row-key="${focusedCustomerId}"]`);
    el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [focusedCustomerId, loading, customers]);

  // Danh sách TOÀN BỘ user (không lọc role/phòng ban) - lấy 1 lần, sau đó
  // lọc CLIENT-SIDE thành 2 danh sách riêng theo ĐÚNG phòng ban (Kinh doanh
  // / Marketing), thay vì gọi 2 API riêng - endpoint GET /users/all vốn đã
  // trả kèm quan hệ `department` cho mỗi user (users.service.ts
  // findEmployees(), relations: ['department']), đủ dữ liệu để lọc mà
  // không cần thêm/sửa gì ở Backend.
  const [salesUsers, setSalesUsers] = useState<
    { id: number; name: string; department?: { id: number; name: string } | null }[]
  >([]);

  const queryClient = useQueryClient();
  const fetchSalesUsers = async () => {
    try {
      // [AGENT] OLD CODE (giữ lại để rollback):
      // const users = await usersApi.getAllForSelect();
      // [AGENT] NEW CODE (9C): dùng chung cache ['users-for-select'] (5 phút).
      const users = await fetchUsersForSelect(queryClient);
      setSalesUsers(users);
    } catch (error) {
      console.error('Fetch sales users error:', error);
    }
  };

  useEffect(() => {
    fetchSalesUsers();
  }, []);

  // Danh sách "Người nhập Data" cho dropdown filter - CHỈ user đã từng tạo
  // >=1 khách hàng (BE lọc sẵn qua GET /customers/creators), KHÔNG lọc theo
  // phòng ban vì người nhập data thực tế có thể ở phòng ban bất kỳ, khác
  // hẳn Marketing/Sales.
  const [creatorUsers, setCreatorUsers] = useState<{ id: number; name: string }[]>([]);

  useEffect(() => {
    customersApi
      .getCreators()
      .then(setCreatorUsers)
      .catch((error) => console.error('Fetch creators error:', error));
  }, []);

  // ⚠️ ĐÃ CHUYỂN (2026-09-10) từ hardcode dò tên phòng ban
  // (`.find((d) => d.name.includes('kinh doanh'))`) sang "Quản lý phụ
  // trách" (Assignment Group Config, xem PLAN_POSITION_...md mục 3.6) - 2
  // config hệ thống `sales`/`marketing` seed sẵn giữ ĐÚNG hành vi cũ (auto
  // map theo tên phòng ban lúc migrate), nhưng giờ Admin có thể sửa lại
  // Phòng ban/Vị trí qua trang `/quan-ly-phu-trach` mà KHÔNG cần deploy lại
  // code - tự động scale khi tổ chức thêm phòng ban mới.
  const { users: salesUsersInDept } = useAssignmentGroupUsers('sales');
  const { users: marketingUsersInDeptRaw } = useAssignmentGroupUsers('marketing');
  // Giữ đúng kiểu dữ liệu cũ mà CustomerFilters/CustomerForm đang mong đợi
  // (`{id, name}[]`, không có field `department` như `salesUsers` gốc) -
  // API mới trả sẵn đúng shape này nên không cần transform thêm.
  const marketingUsersInDept = marketingUsersInDeptRaw;

  // ⚠️ FIX BUG THẬT (rà soát UI Permission): trước đây liệt kê cứng
  // ['admin','manager','assistant'] - lệch hẳn với BE (đã dùng
  // @RequirePermission('customers.import')/('customers.assign') từ lâu).
  // Nếu Admin đổi ma trận quyền qua trang "Phân quyền" (vd rút quyền
  // customers.assign khỏi Manager, hoặc cấp cho 1 role tuỳ chỉnh mới), 2
  // nút này vẫn hiện/ẩn sai cho tới khi có người nhớ sửa lại danh sách cứng
  // ở đây - đúng loại lỗi "UI và API lệch nhau" đã cảnh báo ở nav-config.tsx.
  const canImport = can('customers.import');
  const canExport = can('customers.export');
  const canAssign = can('customers.assign');
  const canDeleteCustomer = can('customers.delete');
  // ⚠️ FIX BUG THẬT: bị bỏ sót so với canImport/canAssign/canDeleteCustomer
  // ngay bên cạnh - nút "+ Thêm khách hàng" trước đây hiện KHÔNG ĐIỀU KIỆN,
  // không hề gọi can('customers.create'). BE đã đòi đúng permission này ở
  // POST /customers từ migration 1778900000000-SplitCustomersManagePermission.ts.
  const canCreate = can('customers.create');
  // ⚠️ MỚI (yêu cầu: dropdown sửa nhanh Trạng thái ngay trong bảng) - ĐÚNG
  // permission PATCH /customers/:id đòi hỏi (`customers.edit`, xem
  // migration 1778900000000-SplitCustomersManagePermission.ts), cùng
  // permission `CustomerInfoTab.tsx` đang dùng cho nút "Chỉnh sửa" ở Drawer
  // chi tiết - không tạo permission/luật riêng, giữ 1 nguồn sự thật.
  const canEditCustomer = can('customers.edit');

  const rowSelection = {
    selectedRowKeys,
    onChange: (newKeys: React.Key[]) => setSelectedRowKeys(newKeys),
    preserveSelectedRowKeys: true,
    // ⚠️ FIX bug checkbox bị đè/cắt ở cột đầu bảng: globals.css ép
    // `table-layout: fixed !important` cho .customer-table - dưới layout
    // fixed, CỘT NÀO KHÔNG khai báo width sẽ bị co gần bằng 0 nếu tổng các
    // cột còn lại (STT 48px + 9 cột %  + Thao tác 60-70px) đã gần lấp đầy
    // 100%. Cột checkbox do antd tự chèn thêm (rowSelection) vốn không có
    // width khai báo -> đúng nguyên nhân checkbox bị bóp méo/chồng lên
    // nhau trong ảnh. Khai báo cứng columnWidth để nó luôn có chỗ đứng
    // riêng, không bị các cột khác giành mất.
    columnWidth: 38,
  };

  // B5-05: chỉ áp dụng response của lần gọi MỚI NHẤT - đổi nhanh 2 filter liên
  // tiếp (vd Trạng thái A -> B) mà request của A về SAU thì thẻ thống kê hiện số
  // của A trong khi bảng (react-query, key đủ filter) đã hiện đúng B.
  const statsSeqRef = useRef(0);
  const fetchStats = async () => {
    const seq = ++statsSeqRef.current;
    setStatsLoading(true);
    try {
      // [AGENT] Gửi CÙNG bộ lọc với bảng để thẻ "Tổng nạp" khớp cột "Nạp tiền"
      const data = await customersApi.getStats({
        search: debouncedSearch || undefined,
        source,
        status,
        salesUserId,
        marketingUserId,
        creatorId,
        dateFrom: dateFrom?.format('YYYY-MM-DD'),
        dateTo: dateTo?.format('YYYY-MM-DD'),
        joinedGroups,
        groupId,
        utmId,
        depositStatus,
      });
      if (seq === statsSeqRef.current) setStats(data);
    } catch (error) {
      console.error('Fetch stats error:', error);
    } finally {
      if (seq === statsSeqRef.current) setStatsLoading(false);
    }
  };

  useEffect(() => {
    fetchStats();
  }, [debouncedSearch, source, status, salesUserId, marketingUserId, creatorId, dateFrom, dateTo, joinedGroups, groupId, utmId, depositStatus]);

  // Khối "Thống kê theo giai đoạn" độc lập với bộ lọc bảng -> chỉ làm mới khi dữ liệu thật sự đổi (thêm/sửa/xoá/nạp), không chạy theo mỗi lần đổi filter.
  const refreshPeriodStats = () => {
    queryClient.invalidateQueries({ queryKey: ['customer-stats', 'period'] });
    queryClient.invalidateQueries({ queryKey: ['all-deposits-stats'] });
    queryClient.invalidateQueries({ queryKey: ['all-withdrawals-stats'] });
    queryClient.invalidateQueries({ queryKey: ['customers-today'] });
    queryClient.invalidateQueries({ queryKey: ['customers-by-status'] });
  };

  // CLICK-DRAWER-01: bấm tên khách trong Modal thống kê -> mở Drawer chi tiết (Modal vẫn mở bên dưới).
  const openCustomerFromStats = (id: number) => {
    setSelectedCustomerId(id);
    setIsDrawerOpen(true);
  };

  const handleDrawerUpdate = async () => {
    await refetchCustomers();
    await fetchStats();
    refreshPeriodStats();
  };

  const handleDeleteCustomer = async (id: number) => {
    try {
      await customersApi.deleteCustomer(id);
      message.success('Đã xóa khách hàng');
      // B5-09: khách đã xoá (vào thùng rác) không được nằm lại trong lựa chọn
      // hàng loạt - nếu không nút "Đổi trạng thái (N)"/"Gán (N)" vẫn đếm và gửi
      // id đã xoá lên BE (preserveSelectedRowKeys giữ key dù dòng đã biến mất).
      setSelectedRowKeys((prev) => prev.filter((k) => Number(k) !== id));
      refetchCustomers();
      fetchStats();
      refreshPeriodStats();
    } catch (error: any) {
      message.error(error?.response?.data?.message || 'Lỗi khi xóa khách hàng');
    }
  };

  const renderAuditTrail = (record: Customer) => {
    const creatorName = record.createdBy?.fullName || record.createdBy?.name || 'Không xác định';
    const updaterName = record.updatedBy?.fullName || record.updatedBy?.name;
    const createdAt = record.createdAt ? dayjs(record.createdAt).format('HH:mm DD/MM/YYYY') : '—';
    const updatedAt = record.updatedAt ? dayjs(record.updatedAt).format('HH:mm DD/MM/YYYY') : null;

    return (
      <div style={{ minWidth: 200, padding: '4px' }}>
        <div>
          <strong>Tạo bởi:</strong> {creatorName}
          <br />
          <span style={{ fontSize: 12, color: 'rgba(255,255,255,0.65)' }}>
            {createdAt}
          </span>
        </div>
        <Divider style={{ margin: '8px 0', borderColor: 'rgba(255,255,255,0.2)' }} />
        {record.updatedBy ? (
          <div>
            <strong>Sửa cuối:</strong> {updaterName}
            <br />
            <span style={{ fontSize: 12, color: 'rgba(255,255,255,0.65)' }}>
              {updatedAt}
            </span>
          </div>
        ) : (
          <div style={{ color: 'rgba(255,255,255,0.45)', fontStyle: 'italic' }}>Chưa có chỉnh sửa</div>
        )}
      </div>
    );
  };

  // B5-11: `columns` được useMemo KHÔNG phụ thuộc bộ lọc, nên các handler gọi
  // từ trong cột (xoá dòng / đổi trạng thái nhanh) trước đây giữ closure CŨ của
  // `fetchStats` -> làm mới thẻ thống kê bằng bộ lọc lúc memo được tạo (thường
  // là "không lọc"), lệch với bảng đang lọc. Gọi qua ref luôn trỏ bản mới nhất.
  const latestHandlersRef = useRef({ handleDeleteCustomer, fetchStats, refreshPeriodStats, refetchCustomers });
  useEffect(() => {
    latestHandlersRef.current = { handleDeleteCustomer, fetchStats, refreshPeriodStats, refetchCustomers };
  });

  const columns: ColumnsType<Customer> = useMemo(() => [
    {
      title: 'STT',
      key: 'stt',
      width: 52, // 40px (trừ padding) không đủ chữ "STT" -> tiêu đề gãy "ST / T".
      align: 'center',
      render: (_, __, index) => (page - 1) * pageSize + index + 1,
    },
    {
      title: 'Ngày nhập',
      dataIndex: 'inputDate',
      key: 'inputDate',
      // ⚠️ FIX BUG THẬT: width % dưới table-layout:fixed không đảm bảo đủ
      // chỗ hiển thị hết nội dung khi container hẹp (laptop nhỏ) - cột bị
      // bóp nhỏ hơn nội dung/tiêu đề thật cần, gây crop chữ ("Ng...",
      // "S..."). Đổi sang width px cố định đúng bằng nhu cầu hiển thị thật +
      // bật `scroll={{ x: 'max-content' }}` ở <Table> bên dưới để khi
      // viewport không đủ rộng, bảng cuộn ngang thay vì bóp chữ.
      width: isLaptop ? 100 : 110, // đủ "Ngày nhập" + nút sắp xếp trên 1 dòng
      render: (date) => dayjs(date).format('DD/MM/YYYY'),
    },
    {
      title: 'Họ và tên',
      dataIndex: 'name',
      key: 'name',
      width: isLaptop ? 160 : 190,
      onCell: () => ({ className: 'col-name' }),
      render: (text, record) => (
        // Inline (không dùng Space/flex): tên dài xuống dòng thì icon ⓘ đi liền sau chữ cuối, không bị đẩy ra giữa ô.
        <span style={{ overflowWrap: 'anywhere' }}>
          <Text strong style={{ color: '#1890ff' }}>{text}</Text>{' '}
          <Tooltip title={renderAuditTrail(record)} mouseEnterDelay={0.3}>
            <InfoCircleOutlined style={{ color: '#1890ff', cursor: 'pointer', fontSize: '12px' }} />
          </Tooltip>
        </span>
      ),
    },
    {
      title: 'SĐT',
      dataIndex: 'phone',
      key: 'phone',
      width: isLaptop ? 100 : 115,
      render: (val) => val ? val : <span style={{ color: '#aaa', fontStyle: 'italic' }}>Chưa có SDT</span>,
    },
    {
      title: 'Nguồn',
      dataIndex: 'source',
      key: 'source',
      width: isLaptop ? 80 : 90,
      render: (source) => <SourceTag source={source} />,
    },
    {
      title: 'UTM',
      dataIndex: 'campaign',
      key: 'campaign',
      width: isLaptop ? 110 : 130,
      ellipsis: { showTitle: true },
      // Có `utm` (đã backfill/chọn từ danh mục) → Tag màu; chưa có → hiện text snapshot cũ.
      render: (campaign: string | undefined, record: Customer) =>
        record.utm ? <UtmTag name={record.utm.name} color={record.utm.color} /> : campaign || '',
    },
    ...(hideSalesField ? [] : [{
      title: 'Sales (Chính + Phụ)',
      key: 'salesUser',
      width: isLaptop ? 150 : 170,
      render: (_: any, record: any) => renderSalesTag(record),
    }]),
    ...(hideMarketingField ? [] : [{
      title: 'Marketing',
      key: 'marketingUser',
      width: isLaptop ? 110 : 125,
      render: (_: any, record: any) => renderMarketingTag(record),
    }]),
    {
      title: 'Trạng thái',
      dataIndex: 'status',
      key: 'status',
      width: isLaptop ? 100 : 110,
      // ⚠️ FIX (yêu cầu: bấm đổi ngay, không cần vào Sửa) - thay
      // `renderStatusTag(status)` tĩnh bằng dropdown sửa nhanh, CHỈ hiện
      // dạng Select khi có `customers.edit` (`canEditCustomer` ở trên,
      // cùng permission nút "Chỉnh sửa" ở CustomerInfoTab.tsx) - không có
      // quyền thì `CustomerStatusSelect` tự fallback về đúng Tag tĩnh cũ.
      render: (status, record: any) => (
        <CustomerStatusSelect
          customerId={record.id}
          status={status}
          canEdit={canEditCustomer}
          // B5-08: đổi trạng thái nhanh tại bảng phải làm mới cả thẻ thống kê
          // (Khách theo trạng thái/Chốt...) - trước đây chỉ refetch bảng nên
          // thẻ phía trên hiện số cũ tới khi F5.
          onSaved={() => {
            latestHandlersRef.current.refetchCustomers();
            latestHandlersRef.current.fetchStats();
            latestHandlersRef.current.refreshPeriodStats();
          }}
        />
      ),
    },
    {
      title: 'Đã joined nhóm',
      key: 'joinedGroups',
      width: isLaptop ? 110 : 125,
      align: 'center',
      render: (_: any, record: any) => renderJoinedGroupsTag(record),
    },
    ...(hideDepositsTab ? [] : [{
      title: () => (
        <div>
          <div>Nạp tiền</div>
          <div style={{ fontSize: '10px', color: '#8c8c8c', fontWeight: 'normal' }}>
            ({depositRangeForColumnLabel})
          </div>
        </div>
      ),
      dataIndex: 'totalDeposit30Days',
      key: 'totalDeposit30Days',
      width: isLaptop ? 110 : 125,
      align: 'right' as const,
      render: (val: any) => (
        <Tooltip title="Tổng tiền nạp dựa trên khoảng ngày">
          <Text strong style={{ color: Number(val) > 0 ? '#52c41a' : '#bfbfbf' }}>
            ${(Number(val) || 0).toLocaleString(undefined, { minimumFractionDigits: 2 })}
          </Text>
        </Tooltip>
      ),
    }]),
    {
      title: 'Ghi chú gần nhất',
      key: 'recentNotes',
      width: isLaptop ? 150 : 170,
      render: (_, record: Customer) => renderRecentNotesCell(record, recentNotesCount),
    },
    // Cột "Thao tác" (nút Xoá) - BỎ HẲN cả cột khi không có quyền
    // `customers.delete`, thay vì để cột rỗng (mỗi ô render `null`) như
    // trước - đỡ tốn 1 cột trống vô nghĩa trên bảng, đúng yêu cầu UI.
    ...(canDeleteCustomer
      ? [
          {
            title: 'Thao tác',
            key: 'action',
            width: isLaptop ? 60 : 70,
            align: 'center' as const,
            render: (_: any, record: Customer) => (
              <Popconfirm
                title="Xóa khách hàng"
                description="Bạn có chắc muốn xóa?"
                onConfirm={(e) => {
                  e?.stopPropagation();
                  // B5-10: trả Promise -> nút "Xóa" hiện loading tới khi xong, không bấm xoá lần 2 được.
                  return latestHandlersRef.current.handleDeleteCustomer(record.id);
                }}
                onCancel={(e) => e?.stopPropagation()}
                okText="Xóa"
                cancelText="Hủy"
                okButtonProps={{ danger: true }}
              >
                <Button
                  type="text"
                  danger
                  icon={<DeleteOutlined />}
                  onClick={(e) => e.stopPropagation()}
                  size="small"
                  title="Xóa khách hàng"
                />
              </Popconfirm>
            ),
          },
        ]
      : []),
  // ⚠️ FIX BUG THẬT: `canDeleteCustomer` trước đây KHÔNG nằm trong dependency
  // array dù đã được dùng trong nội dung cột - nếu quyền tải xong SAU lần
  // render đầu (permissions API luôn async), giá trị `false` ban đầu bị
  // "đông cứng" vĩnh viễn trong closure của useMemo, cột Thao tác/nút Xoá
  // sẽ không bao giờ hiện dù sau đó canDeleteCustomer đã thành true.
  ], [isLaptop, depositRangeForColumnLabel, page, pageSize, user, canDeleteCustomer, canEditCustomer, recentNotesCount, hideSalesField, hideMarketingField, hideDepositsTab]);

  // ⚠️ Thanh cuộn ngang nhân bản ở phía trên bảng khách hàng: Ant Table chỉ
  // có 1 thanh cuộn ngang ở dưới cùng bảng, gây bất tiện khi bảng dài phải
  // kéo xuống cuối mới cuộn được. Tạo 1 div giả overflow-x:auto phía trên,
  // đồng bộ scrollLeft 2 chiều với `.ant-table-content` (container cuộn
  // ngang thật của antd khi chỉ set scroll.x, không set scroll.y).
  useEffect(() => {
    const wrapper = tableWrapperRef.current;
    if (!wrapper) return;
    const contentEl = wrapper.querySelector('.ant-table-content') as HTMLElement | null;
    const innerTable = wrapper.querySelector('.ant-table-content > table') as HTMLElement | null;
    if (!contentEl || !innerTable) return;

    const syncWidth = () => setTableScrollWidth(innerTable.scrollWidth);
    syncWidth();

    const handleContentScroll = () => {
      if (isSyncingScrollRef.current) { isSyncingScrollRef.current = false; return; }
      if (topScrollRef.current) {
        isSyncingScrollRef.current = true;
        topScrollRef.current.scrollLeft = contentEl.scrollLeft;
      }
    };
    contentEl.addEventListener('scroll', handleContentScroll);

    const resizeObserver = new ResizeObserver(syncWidth);
    resizeObserver.observe(innerTable);

    return () => {
      contentEl.removeEventListener('scroll', handleContentScroll);
      resizeObserver.disconnect();
    };
    // Re-attach mỗi khi dữ liệu/cột đổi vì antd có thể remount phần content.
  }, [customers, columns, isMobile]);

  const handleTopScrollBarScroll = (e: React.UIEvent<HTMLDivElement>) => {
    if (isSyncingScrollRef.current) { isSyncingScrollRef.current = false; return; }
    const contentEl = tableWrapperRef.current?.querySelector('.ant-table-content') as HTMLElement | null;
    if (contentEl) {
      isSyncingScrollRef.current = true;
      contentEl.scrollLeft = e.currentTarget.scrollLeft;
    }
  };

  // ⚠️ FIX BUG THẬT: nút "X" (clear) trên các Select (Sales/Marketing/Người
  // nhập Data/Nguồn/Trạng thái/Đã joined nhóm...) không tắt được filter,
  // phải F5 cả trang mới hết. Nguyên nhân: `antd Select allowClear` gọi
  // `onChange(undefined)` khi bấm X, CustomerFilters spread ra
  // `{ ...filters, salesUserId: undefined, page: 1 }` - object NÀY LUÔN có
  // key `salesUserId` (dù value là undefined). Check cũ `!== undefined` coi
  // "value undefined" giống hệt "key không đổi" nên bỏ qua, KHÔNG BAO GIỜ
  // set lại state về undefined được. Sửa bằng cách kiểm tra SỰ TỒN TẠI của
  // key (`in`) thay vì kiểm tra giá trị - CustomerFilters luôn gửi đủ toàn
  // bộ key mỗi lần đổi (spread từ `filters` hiện tại), nên cách này an toàn.
  const handleFiltersChange = (newFilters: any) => {
    if ('search' in newFilters) setSearchText(newFilters.search ?? '');
    if ('source' in newFilters) setSource(newFilters.source);
    if ('status' in newFilters) setStatus(newFilters.status);
    if ('salesUserId' in newFilters) setSalesUserId(newFilters.salesUserId);
    if ('marketingUserId' in newFilters) setMarketingUserId(newFilters.marketingUserId);
    if ('creatorId' in newFilters) setCreatorId(newFilters.creatorId);
    if ('dateFrom' in newFilters) setDateFrom(newFilters.dateFrom ? dayjs(newFilters.dateFrom) : null);
    if ('dateTo' in newFilters) setDateTo(newFilters.dateTo ? dayjs(newFilters.dateTo) : null);
    if ('joinedGroups' in newFilters) setJoinedGroups(newFilters.joinedGroups);
    if ('groupId' in newFilters) setGroupId(newFilters.groupId);
    if ('utmId' in newFilters) setUtmId(newFilters.utmId);
    if ('depositStatus' in newFilters) setDepositStatus(newFilters.depositStatus);
    if (newFilters.page) setPage(newFilters.page);
  };

  // Nút "Lọc trạng thái này" ở khối Thống kê: áp status + đúng khoảng "Ngày nhập" của kỳ đang xem để số dòng ở bảng
  // KHỚP số trên thống kê (thống kê đếm theo inputDate). Bỏ lọc thì xoá cả status lẫn khoảng ngày đó.
  const handleFilterFromPeriodStats = (f: { status?: string; statusName?: string; dateFrom?: string; dateTo?: string }) => {
    handleFiltersChange({ status: f.status, dateFrom: f.dateFrom, dateTo: f.dateTo, page: 1 });
    if (f.status) {
      message.info(`Đã lọc trạng thái "${f.statusName ?? f.status}" theo ngày nhập của kỳ đang xem`);
      requestAnimationFrame(() => document.getElementById('customer-list-card')?.scrollIntoView({ behavior: 'smooth', block: 'start' }));
    }
  };

  const handleTableChange = (
    pagination: TablePaginationConfig,
    _filters: Record<string, FilterValue | null>,
    sorter: SorterResult<Customer> | SorterResult<Customer>[]
  ) => {
    if (pagination.current) setPage(pagination.current);
    if (pagination.pageSize) setPageSize(pagination.pageSize);

    const sorterResult = Array.isArray(sorter) ? sorter[0] : sorter;
    
    if (sorterResult.field && sorterResult.order) {
      setSortField(sorterResult.field as string);
      setSortOrder(sorterResult.order === 'ascend' ? 'ASC' : 'DESC');
    } else {
      // Bỏ sort trên cột (bấm tới lần thứ 3) -> quay về ĐÚNG default của
      // trang (xem giải thích ở khai báo state `sortField` phía trên),
      // KHÔNG phải 'createdAt' - tránh lặp lại đúng bug vừa fix.
      setSortField('inputDate');
      setSortOrder('DESC');
    }
  };

  const renderToolbar = () => (
    <Space className="mobile-toolbar" size={isLaptop ? 4 : 8}>
      {!isMobile && (
        <Space size={4} title='Số ghi chú gần nhất hiển thị trong tooltip cột "Ghi chú gần nhất"'>
          {!isLaptop && <Text style={{ fontSize: 12, color: '#8c8c8c' }}>Ghi chú gần nhất:</Text>}
          <Select
            size="small"
            value={recentNotesCount}
            style={{ width: isLaptop ? 58 : 90 }}
            onChange={(val: 3 | 5) => setRecentNotesCount(val)}
            options={[
              { value: 3, label: isLaptop ? '3' : '3 gần nhất' },
              { value: 5, label: isLaptop ? '5' : '5 gần nhất' },
            ]}
          />
        </Space>
      )}
      <Button 
        icon={<ReloadOutlined />} 
        onClick={() => { refetchCustomers(); fetchStats(); refreshPeriodStats(); }} 
        title="Làm mới"
        size={isLaptop ? 'small' : 'middle'}
      >
        {!isMobile && !isLaptop && 'Làm mới'}
      </Button>
      {canCreate && (
        <Button 
          type="primary" 
          icon={<PlusOutlined />} 
          onClick={() => setIsCreateOpen(true)} 
          title="Thêm khách hàng"
          size={isLaptop ? 'small' : 'middle'}
        >
          {!isMobile && !isLaptop && 'Thêm khách hàng'}
        </Button>
      )}
      {canImport && (
        <Button 
          icon={<UploadOutlined />} 
          onClick={() => setIsImportOpen(true)} 
          title="Nhập Excel"
          size={isLaptop ? 'small' : 'middle'}
        >
          {!isMobile && !isLaptop && 'Nhập Excel'}
        </Button>
      )}
      {canExport && (
        <Button
          icon={<DownloadOutlined />}
          onClick={() => setIsExportOpen(true)}
          title="Xuất Excel"
          size={isLaptop ? 'small' : 'middle'}
        >
          {!isMobile && !isLaptop && 'Xuất Excel'}
        </Button>
      )}
      {canEditCustomer && selectedRowKeys.length > 0 && !isMobile && (
        <Button
          icon={<SwapOutlined />}
          onClick={() => setIsBulkStatusOpen(true)}
          size={isLaptop ? 'small' : 'middle'}
        >
          {isLaptop ? `Đổi status (${selectedRowKeys.length})` : `Đổi trạng thái (${selectedRowKeys.length})`}
        </Button>
      )}
      {canAssign && selectedRowKeys.length > 0 && !isMobile && (
        <Button 
          type="primary" 
          icon={<UsergroupAddOutlined />} 
          onClick={() => setIsAssignOpen(true)}
          size={isLaptop ? 'small' : 'middle'}
        >
          {isLaptop ? `Gán (${selectedRowKeys.length})` : `Gán cho Sales (${selectedRowKeys.length})`}
        </Button>
      )}
    </Space>
  );

  return (
    <>
    {/* STATS-SYNC-01: dải "Giai đoạn thống kê" - cùng bộ chọn kỳ với khối bên dưới, áp cho TẤT CẢ thẻ phía dưới. */}
    <div
      data-testid="stats-period-bar"
      style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 12, marginBottom: 12 }}
    >
      <Typography.Text>
        Giai đoạn thống kê:{' '}
        <Typography.Text strong>{statsPeriodLabel ? `${statsPeriodLabel.charAt(0).toUpperCase()}${statsPeriodLabel.slice(1)}` : '...'}</Typography.Text>
        {statsPeriodRange && statsPeriodLabel !== statsPeriodRange && (
          <Typography.Text type="secondary"> ({statsPeriodRange})</Typography.Text>
        )}
      </Typography.Text>
      <PeriodPicker selection={periodSelection} onChange={setPeriodSelection} />
    </div>

    <StatsCards 
      periodRange={statsPeriodRange}
      periodNew={periodData?.current.input.entered ?? 0}
      periodClosed={periodData?.current.handled.closed ?? 0}
      stats={stats && {
        ...stats,
        totalDepositAmount: periodData?.current.cash.amount ?? 0,
        totalWithdrawalAmount: periodData?.current.cash.withdrawalAmount ?? 0,
        netDepositAmount: periodData?.current.cash.netAmount ?? 0,
      }}
      loading={statsLoading} 
      moneyLoading={periodLoading}
      periodLabel={statsPeriodLabel}
      onCardClick={(type) => {
        // Modal tiền mở ra đúng khoảng ngày của kỳ đang xem (đổi tiếp được trong Modal).
        if (type === 'deposit' || type === 'withdrawal' || type === 'net') {
          setDateRange(periodData ? [dayjs(periodData.period.from), dayjs(periodData.period.to)] : null);
        }
        setModalType(type);
      }}
        hideDeposit={hideDepositsTab}
        hideFinance={hideWithdrawalsTab}
    />

    <CustomerPeriodStats
      hideDeposit={hideDepositsTab}
      hideWithdrawals={hideWithdrawalsTab}
      selection={periodSelection}
      onSelectionChange={setPeriodSelection}
      activeStatus={status}
      onFilterStatus={handleFilterFromPeriodStats}
    />
    
    <Card id="customer-list-card" title="Danh sách khách hàng" extra={renderToolbar()}>
      {isMobile ? (
        <Collapse 
          ghost 
          style={{ marginBottom: 12 }} 
          items={[
            { 
              key: '1', 
              label: '🔍 Bộ lọc & Tìm kiếm', 
              children: (
                <div style={{ marginTop: -8 }}>
                  <CustomerFilters
                    filters={{
                      search: searchText,
                      source,
                      status,
                      salesUserId,
                      marketingUserId,
                      creatorId,
                      dateFrom: dateFrom?.format('YYYY-MM-DD'),
                      dateTo: dateTo?.format('YYYY-MM-DD'),
                      joinedGroups,
                      groupId,
                      utmId,
                      depositStatus,
                    }}
                    salesUsers={salesUsersInDept}
                    marketingUsers={marketingUsersInDept}
                    creatorUsers={creatorUsers}
                    onFiltersChange={handleFiltersChange}
                    hideSalesFilter={hideSalesField}
                    hideMarketingFilter={hideMarketingField}
                  />
                </div>
              )
            }
          ]} 
        />
      ) : (
        <CustomerFilters
          filters={{
            search: searchText,
            source,
            status,
            salesUserId,
                marketingUserId,
                creatorId,
            dateFrom: dateFrom?.format('YYYY-MM-DD'),
            dateTo: dateTo?.format('YYYY-MM-DD'),
            joinedGroups,
            groupId,
            utmId,
            depositStatus,
          }}
              salesUsers={salesUsersInDept}
              marketingUsers={marketingUsersInDept}
              creatorUsers={creatorUsers}
          onFiltersChange={handleFiltersChange}
              hideSalesFilter={hideSalesField}
              hideMarketingFilter={hideMarketingField}
        />
      )}

      {isMobile ? (
        <div style={{ padding: '0 4px' }}>
          {customers.map((record, index) => (
            <CustomerMobileCard
              key={record.id}
              record={record}
              index={index}
              page={page}
              pageSize={pageSize}
              onRowClick={(id) => { setSelectedCustomerId(id); setIsDrawerOpen(true); if (id !== focusedCustomerId) clearFocus(); }}
              canDelete={canDeleteCustomer}
              onDelete={handleDeleteCustomer}
              focusClassName={
                focusedCustomerId === record.id
                  ? focusPhase === 'flash'
                    ? 'notif-focus-flash notif-focus-flash-card'
                    : focusPhase === 'marked'
                      ? 'notif-focus-marked notif-focus-marked-card'
                      : undefined
                  : undefined
              }
            />
          ))}
          <Pagination
            current={page}
            pageSize={pageSize}
            total={total}
            size="small"
            simple
            onChange={(p, ps) => { setPage(p); setPageSize(ps || pageSize); }}
            style={{ textAlign: 'center', marginTop: 12 }}
          />
        </div>
      ) : (
            <div ref={tableWrapperRef}>
              {tableScrollWidth > 0 && (
                <div
                  ref={topScrollRef}
                  onScroll={handleTopScrollBarScroll}
                  style={{ overflowX: 'auto', overflowY: 'hidden', marginBottom: 4 }}
                >
                  <div style={{ width: tableScrollWidth, height: 1 }} />
                </div>
              )}
        <Table
          className="customer-table"
          rowSelection={canAssign || canEditCustomer ? rowSelection : undefined}
              // ⚠️ FIX BUG THẬT: thiếu `scroll.x` là nguyên nhân gốc khiến bảng bị
              // crop chữ ở màn hình laptop nhỏ - table-layout:fixed (CSS
              // .customer-table) ép TẤT CẢ cột co lại vừa đúng bề rộng container
              // dù đã khai width cố định, làm nội dung/tiêu đề bị `text-overflow:
              // ellipsis` cắt ngắn ("S...", "Marke...", "Đã j..."). `scroll: {
              // x: 'max-content' }` cho antd biết: nếu tổng width các cột lớn
              // hơn container, hãy giữ nguyên width khai báo và cho cuộn ngang
              // thay vì bóp nhỏ - đảm bảo hiển thị đủ 100% nội dung.
              // Dùng TỔNG width các cột thay vì 'max-content': 'max-content' lấy cả chữ dài nhất (tên / UTM / ghi chú)
              // làm bề rộng bảng rồi chia phần dư cho mọi cột -> 1 khách tên dài là cả bảng phình, cột lệch nhau.
              scroll={{ x: scrollXOf(columns, { extra: canAssign || canEditCustomer ? 32 : 0 }) }}
          columns={columns.map(col => ({
            ...col,
            sorter: ['name', 'phone', 'status', 'inputDate', 'createdAt', 'totalDeposit30Days'].includes(col.key as string),
            sortOrder: sortField === col.key ? (sortOrder === 'ASC' ? 'ascend' : 'descend') : null,
          }))}
          dataSource={customers}
          rowKey="id"
          loading={loading}
          size="small"
          onChange={handleTableChange}
          rowClassName={(record) =>
            focusedCustomerId === record.id
              ? focusPhase === 'flash'
                ? 'notif-focus-flash'
                : focusPhase === 'marked'
                  ? 'notif-focus-marked'
                  : ''
              : ''
          }
          onRow={(record) => ({
            onClick: () => {
              setSelectedCustomerId(record.id);
              setIsDrawerOpen(true);
              if (record.id !== focusedCustomerId) clearFocus();
            },
            style: { cursor: 'pointer' }
          })}
          pagination={{
            current: page,
            pageSize: pageSize,
            total: total,
            showSizeChanger: true,
            showTotal: (total) => `Tổng cộng ${total} khách hàng`,
            onChange: (newPage, newPageSize) => {
              setPage(newPage);
              setPageSize(newPageSize);
            },
          }}
        />
            </div>
      )}
    </Card>

    <CustomerDetailDrawer
      open={isDrawerOpen}
      customerId={selectedCustomerId}
      zIndex={modalType ? 1100 : undefined}
        // ⚠️ ĐỔI HÀNH VI (2026-09-22, theo yêu cầu tường minh của chủ dự án):
        // trước đây đóng Drawer (bấm X / bấm mask / Esc) LUÔN gọi `clearFocus()`
        // - đóng xem xong 1 khách từ thông báo là mất luôn viền cam, dù chỉ
        // đang tạm đóng Drawer để nhìn cả bảng. Giờ CHỈ xoá highlight khi
        // người dùng bấm sang 1 hàng KHÁC (xem `onRow`/`onRowClick` bên dưới -
        // đã có sẵn `if (id !== focusedCustomerId) clearFocus()`) hoặc rời
        // trang - đóng/mở lại Drawer của ĐÚNG khách đó không còn xoá highlight.
        onClose={() => setIsDrawerOpen(false)}
      onUpdate={handleDrawerUpdate}
    />

    <ImportExcelModal
      open={isImportOpen}
      onClose={() => setIsImportOpen(false)}
      onSuccess={() => {
        refetchCustomers();
        // B5-08: nhập Excel thêm khách -> thẻ thống kê cũng phải đổi.
        fetchStats();
        refreshPeriodStats();
      }}
    />

      <ExportCustomersModal
        open={isExportOpen}
        onClose={() => setIsExportOpen(false)}
        pageFilters={{
          search: debouncedSearch,
          source,
          status,
          salesUserId,
          marketingUserId,
          creatorId,
          dateFrom: dateFrom?.format('YYYY-MM-DD'),
          dateTo: dateTo?.format('YYYY-MM-DD'),
          joinedGroups,
          groupId,
          utmId,
          depositStatus,
        }}
        sortField={sortField}
        sortOrder={sortOrder}
        salesUsers={salesUsersInDept}
        marketingUsers={marketingUsersInDept}
        creatorUsers={creatorUsers}
        hideSalesFilter={hideSalesField}
        hideMarketingFilter={hideMarketingField}
      />

    <BulkStatusModal
      open={isBulkStatusOpen}
      selectedRowKeys={selectedRowKeys}
      onClose={() => setIsBulkStatusOpen(false)}
      onSuccess={() => {
        setSelectedRowKeys([]);
        refetchCustomers();
        // B5-08: đổi trạng thái hàng loạt (hoặc Hoàn tác) cũng đổi số ở thẻ thống kê.
        fetchStats();
        refreshPeriodStats();
      }}
    />

    <BulkAssignModal
      open={isAssignOpen}
      selectedRowKeys={selectedRowKeys}
      onClose={() => setIsAssignOpen(false)}
      onSuccess={() => {
        setSelectedRowKeys([]);
        refetchCustomers();
      }}
    />

    <CustomerForm
      open={isCreateOpen}
      onClose={() => setIsCreateOpen(false)}
      onSuccess={() => {
        refetchCustomers();
        fetchStats();
        refreshPeriodStats();
      }}
    />

    <WithdrawalStatModals
      onOpenCustomer={openCustomerFromStats}
      type={modalType === 'withdrawal' || modalType === 'net' ? modalType : null}
      onClose={() => setModalType(null)}
      deposits={netDepositData}
      withdrawals={withdrawalData}
      loading={withdrawalLoading || (modalType === 'net' && netDepositLoading)}
      dateRange={dateRange}
      onDateRangeChange={setDateRange}
    />

    <StatModals
      onOpenCustomer={openCustomerFromStats}
      todayVisible={modalType === 'today'}
      onTodayClose={() => setModalType(null)}
      todayData={todayData}
      todayLoading={todayLoading || !statsWindow}
      periodLabel={statsPeriodLabel}
      periodRange={statsPeriodRange}

      statusVisible={modalType === 'status'}
      onStatusClose={() => setModalType(null)}
      statusData={statusData}
      statusLoading={statusLoadingDetailed || !statsWindow}

      depositVisible={modalType === 'deposit'}
      onDepositClose={() => setModalType(null)}
      depositData={depositData}
      depositLoading={depositLoadingdetailed}
      depositDateRange={dateRange}
      onDepositDateRangeChange={setDateRange}
      depositSortBy={depositSortBy}
      depositSortOrder={depositSortOrder}
      onDepositSortChange={(field, order) => {
        setDepositSortBy(field);
        setDepositSortOrder(order);
      }}
    />
    </>
  );
}

// Wrapper bắt buộc cho useSearchParams() trong Next.js App Router - nếu
// không có Suspense bọc ngoài, `next build` sẽ lỗi và chặn deploy Vercel.
export default function CustomersPage() {
  return (
    <Suspense fallback={null}>
      <CustomersPageContent />
    </Suspense>
  );
}