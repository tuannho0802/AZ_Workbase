'use client';

import { TaskSupervisorsDrawer } from '@/components/periodic-tasks/TaskSupervisorsDrawer';
import { readTaskPagePrefs, writeTaskPagePrefs, type TaskPageView } from '@/lib/periodic-tasks/task-page-prefs';
import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useRouter, usePathname, useSearchParams } from 'next/navigation';
import {
  Table,
  Button,
  Space,
  Modal,
  Form,
  Input,
  Select,
  DatePicker,
  TimePicker,
  App,
  Typography,
  Tooltip,
  Row,
  Col,
  ColorPicker,
  Alert,
  Avatar,
  Segmented,
  Switch,
  Badge,
  Empty,
  Pagination,
  Spin,
} from 'antd';
import { Tag } from '@/components/common/ThemedTag';
import {
    PlusOutlined,
    EyeOutlined,
    UserOutlined,
    DeleteOutlined,
    SearchOutlined,
    SettingOutlined,
    LockOutlined,
    FlagFilled,
    TableOutlined,
    UnorderedListOutlined,
    AppstoreOutlined,
    CalendarOutlined,
    FilterOutlined,
} from '@ant-design/icons';
import dayjs, { Dayjs } from 'dayjs';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useMyPermissions } from '@/lib/hooks/useMyPermissions';
import { useQuery } from '@tanstack/react-query';
import { periodicTasksApi } from '@/lib/api/periodic-tasks.api';
import { periodicTaskDeleteAccess } from '@/lib/utils/periodicTaskDeleteAccess';
import { useDebounce } from '@/lib/hooks/useDebounce';
import { useDepartments } from '@/lib/hooks/useDepartments';
import { usePeriodicTaskAssignScope } from '@/lib/hooks/usePeriodicTaskAssignScope';
import { useUsersList } from '@/lib/hooks/useUsers';
import { usePeriodicTaskStatuses } from '@/lib/hooks/usePeriodicTaskStatuses';
import { useGuardedUpdatePeriodicTask } from '@/lib/hooks/useGuardedUpdatePeriodicTask';
import { useInlineTaskSave } from '@/lib/hooks/useInlineTaskSave';
import { useCustomers } from '@/lib/hooks/useCustomers';
import { useCustomerStatuses } from '@/lib/hooks/useCustomerStatuses';
import { useAddTaskCustomers, useRemoveTaskCustomer } from '@/lib/hooks/usePeriodicTaskCustomers';
import { useAddTaskSecondaryAssignee, useRemoveTaskSecondaryAssignee } from '@/lib/hooks/usePeriodicTaskSecondaryAssignees';
import {
    usePeriodicTasks,
    usePeriodicTasksInfinite,
    flattenTaskPages,
    VIEW_PAGE_SIZE,
    CALENDAR_PAGE_SIZE,
    usePeriodicTask,
    useCreatePeriodicTask,
    useDeletePeriodicTask,
    useLockPeriodicTask,
    useUnlockPeriodicTask,
} from '@/lib/hooks/usePeriodicTasks';
import {
    PeriodicTask,
    PeriodType,
    PERIOD_TYPE_LABELS,
    CreatePeriodicTaskPayload,
} from '@/lib/api/periodic-tasks.api';
import { resolveEntityColor, DEFAULT_ENTITY_COLOR } from '@/lib/utils/entityColor';
import { Customer } from '@/lib/types/customer.types';
import { getApiErrorMessage } from '@/lib/utils/error-message.util';
import { useRoleColorMap, useRoleColors } from '@/lib/hooks/useRoleColorMap';
import { TaskLinksModal } from '@/components/periodic-tasks/TaskLinksModal';
import { TaskCustomersModal } from '@/components/periodic-tasks/TaskCustomersModal';
import { TaskAssignees } from '@/components/periodic-tasks/TaskAssignees';
import { TaskChecklistModal } from '@/components/periodic-tasks/TaskChecklistModal';
import { TaskAuditLogsModal } from '@/components/periodic-tasks/TaskAuditLogsModal';
import { TaskStatusLogsList } from '@/components/periodic-tasks/TaskStatusLogsList';
import { TaskActionsBar } from '@/components/periodic-tasks/TaskActionsBar';
import { TaskTrashTab } from '@/components/periodic-tasks/TaskTrashTab';
import {
    MAX_TASK_RANGE_DAYS,
    clampRange,
    getMonthRange,
    getThisWeekRange,
    getLastWeekRange,
    getNextMonthRange,
    getNextWeekRange,
    type DateRangeTuple,
} from '@/lib/utils/periodicTaskRange';
import { PeriodicTaskMobileList } from '@/components/periodic-tasks/PeriodicTaskMobileList';
import { TaskFeedbackCell } from '@/components/periodic-tasks/TaskFeedbackCell';
import {
    DEFAULT_FEEDBACK_LIMIT,
    FEEDBACK_LIMIT_OPTIONS,
    TaskFeedbackProvider,
} from '@/components/periodic-tasks/TaskFeedbackContext';
import { useIsMobile } from '@/lib/hooks/useIsMobile';
import { PeriodicTasksAgendaView } from '@/components/periodic-tasks/PeriodicTasksAgendaView';
import { PeriodicTasksKanbanView } from '@/components/periodic-tasks/PeriodicTasksKanbanView';
import { PeriodicTasksCalendarView } from '@/components/periodic-tasks/PeriodicTasksCalendarView';
import { LoadMoreBar } from '@/components/periodic-tasks/LoadMoreBar';
import { getOverdueDays, isManualOverdueActive, isOverdueFlagged } from '@/lib/utils/periodicTaskOverdue';
import { TaskTitlePill, TaskChainBadge } from '@/components/periodic-tasks/TaskTitlePill';
import { buildTaskLinkChains, sortTasksByChain, getChainRunFlags } from '@/lib/utils/taskLinkChains';
import { useTaskLinksAmong } from '@/lib/hooks/usePeriodicTaskLinks';
import { customerPhoneDisplay, customerPlainLabel, renderCustomerOption } from '@/components/common/customer-option-render';
import { SimpleList } from '@/components/common/SimpleList';
import { LinkifiedText } from '@/components/common/LinkifiedText';
import { CustomerQuickFilterButton, CustomerQuickFilters, EMPTY_CUSTOMER_QUICK_FILTERS } from '@/components/common/customer-quick-filter';
import { PeriodTypeTag } from '@/components/periodic-tasks/PeriodTypeTag';
import { useInFlightGuard } from '@/lib/periodic-tasks/in-flight-guard';
import { diffSecondaryAssignees } from '@/lib/periodic-tasks/secondary-assignee-diff';
import { themeText } from '@/lib/user-settings/themed-colors';

const { Title, Text } = Typography;
const { RangePicker } = DatePicker;

/**
 * Quick filter thời gian nhanh. Tuần luôn bắt đầu từ Thứ Hai (chuẩn VN),
 * không phụ thuộc locale dayjs. Kết quả set thẳng vào `dateRange`, BE lọc theo
 * kiểu giao khoảng (periodEndDate >= dateFrom && periodStartDate <= dateTo).
 */
type QuickRangeKey = 'nextWeek' | 'nextMonth' | 'today' | 'thisWeek' | 'lastWeek' | 'thisMonth' | 'lastMonth';
const QUICK_RANGES: { key: QuickRangeKey; label: string }[] = [
    { key: 'nextWeek', label: 'Tuần sau' },
    { key: 'nextMonth', label: 'Tháng sau' },
    { key: 'today', label: 'Hôm nay' },
    { key: 'thisWeek', label: 'Tuần này' },
    { key: 'lastWeek', label: 'Tuần trước' },
    { key: 'thisMonth', label: 'Tháng này' },
    { key: 'lastMonth', label: 'Tháng trước' },
];
const getQuickRange = (key: QuickRangeKey): [Dayjs, Dayjs] => {
    const now = dayjs();
    switch (key) {
        case 'nextWeek':
            return getNextWeekRange(now);
        case 'nextMonth':
            return getNextMonthRange(now);
        case 'today':
            return [now.startOf('day'), now.endOf('day')];
        case 'thisWeek': {
            const monday = now.startOf('day').subtract((now.day() + 6) % 7, 'day');
            return [monday, monday.add(6, 'day').endOf('day')];
        }
        case 'lastWeek':
            return getLastWeekRange(now);
        case 'thisMonth':
            return [now.startOf('month'), now.endOf('month')];
        case 'lastMonth': {
            const lm = now.subtract(1, 'month');
            return [lm.startOf('month'), lm.endOf('month')];
        }
    }
};

/*
 * Cắt CỨNG Mô tả/Ghi chú theo ký tự (không dựa CSS ellipsis - xem bug 2026-09-21:
 * chuỗi dài liền làm cột Table tự nở) nay do `<LinkifiedText maxLength={60} />`
 * đảm nhiệm để không làm hỏng URL (href giữ đủ, chỉ chữ hiển thị bị cắt).
 */

/**
 * Trang chính "Công việc định kỳ" (Phase 1 + 2 + 5 + 6 -
 * PLAN_PERIODIC_TASKS_MODULE.md mục 6). Phase 2 (liên kết cha-con DAG +
 * % hoàn thành), Phase 3 (gắn Customer), Phase 4 (Phụ trách phụ) được UI qua
 * nút "Liên kết" mở `TaskLinksModal` - xem file đó. Phase 5 (Khoá/Mở khoá -
 * `is_locked`, PLAN mục 2.9) dựng NGAY tại trang này (không phải trong
 * `TaskLinksModal`) vì đây là hành động "chốt/gate" cấp Task, tương tự Sửa/
 * Xoá - không phải dữ liệu con như liên kết/Customer/Phụ trách phụ. Phase 6
 * (checklist con kiểu Trello) qua nút "Checklist" mở `TaskChecklistModal`
 * riêng (không nhét vào `TaskLinksModal` - đủ lớn để tách thành nhóm chức
 * năng độc lập của riêng nó) - xem file đó. Phase 7 (CUỐI - audit log riêng)
 * qua nút "Lịch sử" mở `TaskAuditLogsModal` riêng (chỉ xem, không có hành
 * động sửa nào nên không cần gate `periodic_tasks.edit`) - xem file đó.
 * Phase 8 (PLAN mục Phase 8, "Cải tiến view switcher") thêm `Segmented` đổi
 * giữa 4 giao diện xem: 'table' (gốc, giữ nguyên 100%, có phân trang) /
 * 'agenda' (mặc định - `PeriodicTasksAgendaView`, gộp theo Ngày, mặc định mở
 * đúng hôm nay/gần nhất - giải quyết vấn đề khó kiểm tra ngày giờ ở bảng
 * gốc) / 'kanban' (`PeriodicTasksKanbanView`, kéo-thả đổi statusId qua
 * `@dnd-kit`) / 'calendar' (`PeriodicTasksCalendarView`, dùng `Calendar` có
 * sẵn của antd). Nhóm nút Thao tác tách ra `TaskActionsBar` dùng chung cho
 * cả 4 view (tránh lệch RBAC giữa các nơi) - xem JSDoc từng file trong
 * `components/periodic-tasks/`. View 4 (Timeline/Gantt rút gọn) CỐ TÌNH lùi
 * lại theo đúng research (ROI thấp với quy mô Task hiện tại, cần thư viện
 * vẽ riêng) - xem entry Phase 8 ở `WORKFLOW_LOG.md`.
 *
 * 2 permission tách bạch (PLAN mục 2.9):
 *  - `periodic_tasks.approve`: bật/tắt được `is_locked` (2 chiều tự do,
 *    KHÔNG phải workflow 1 chiều) - nút Khoá/Mở khoá CHỈ hiện khi có quyền
 *    này (`canApprove`).
 *  - `periodic_tasks.edit_locked`: khi Task ĐANG khoá, có được bấm "Sửa"
 *    hay không - THIẾU quyền này thì nút "Sửa" vẫn HIỆN (để user biết Task
 *    tồn tại và mình có `periodic_tasks.edit`) nhưng bị `disabled` kèm
 *    Tooltip giải thích, tránh gọi PATCH rồi nhận 403 mới biết.
 *
 * RBAC: mọi filter/scope (own/department/all) đã được BE tự áp qua
 * `PeriodicTaskAccessHelper` (xem `periodic-tasks.service.ts`) - FE chỉ việc
 * gọi `/periodic-tasks` bình thường, KHÔNG tự lọc lại theo user.
 */
function PeriodicTasksPageContent() {
    const { message } = App.useApp();
    const router = useRouter();
    const pathname = usePathname();
    const searchParams = useSearchParams();
    const user = useAuthStore((s) => s.user);
    const { can, scope, isLoading: permissionsLoading } = useMyPermissions();

    // ── Highlight "mục tiêu" khi bấm 1 thông báo Công việc (mirror ĐÚNG cơ
    // chế đã làm cho Khách hàng ở `customers/page.tsx`) - `resolve-link.ts`
    // đã điều hướng `/cong-viec-dinh-ky?focus=<taskId>&nid=<notifId>` từ lâu
    // (Phase 4), nhưng trang này trước giờ CHƯA đọc `focus` nên bấm thông
    // báo Công việc chỉ mở trang trơn, không có gì xảy ra - đúng phản ánh
    // "task chưa highlight như customer". `nid` (id thông báo) không cần
    // đọc ở đây - đánh dấu đã đọc đã xử lý ngay khi bấm ở `useNotificationActions`.
    const [focusedTaskId, setFocusedTaskId] = useState<number | null>(null);
    const [focusPhase, setFocusPhase] = useState<'flash' | 'marked' | null>(null);
    const clearFocus = () => {
        setFocusedTaskId(null);
        setFocusPhase(null);
    };
    // Tránh auto-mở lại Modal Sửa nhiều lần cho CÙNG 1 lượt `focus=` (effect
    // dò `tableTasksSorted` chạy lại mỗi khi list đổi - fetch lại/đổi trang).
    const focusAutoOpenedRef = useRef(false);

    useEffect(() => {
        const focusParam = searchParams.get('focus');
        if (focusParam) {
            const parsedId = Number(focusParam);
            if (!Number.isNaN(parsedId)) {
                setFocusedTaskId(parsedId);
                setFocusPhase('flash');
                focusAutoOpenedRef.current = false;
                // Agenda/Kanban/Lịch tháng (3 view mặc định/khác) chưa có
                // `rowClassName` highlight - ép về view Bảng để CHẮC CHẮN
                // thấy được viền cam, giống bảng Khách hàng.
                setView('table');
            }
            // Xoá param khỏi URL sau khi dùng - tránh F5/back mở nhầm lại
            // (mirror đúng pattern `customers/page.tsx`).
            router.replace(pathname);
        }
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [searchParams]);

    // Nhấp nháy 0.8s × 3 rồi chuyển sang giữ viền cam tới khi người dùng bấm
    // sang Task khác (xem `openEditModal` bên dưới) hoặc rời trang - KHÔNG
    // xoá khi đóng Modal Sửa (mirror đúng hành vi Khách hàng vừa đổi).
    useEffect(() => {
        if (focusPhase !== 'flash') return;
        const timer = setTimeout(() => setFocusPhase('marked'), 2400);
        return () => clearTimeout(timer);
    }, [focusPhase, focusedTaskId]);

    useEffect(() => {
        if (!permissionsLoading && user && !can('periodic_tasks.view')) {
            router.replace('/customers');
        }
    }, [user, router]);

    const canCreate = can('periodic_tasks.create');
    const canEdit = can('periodic_tasks.edit');
    // Xoá THEO SCOPE - mirror ĐÚNG BE (`PeriodicTasksService.remove()`), xem `periodicTaskDeleteAccess`:
    //  - own: chỉ Task do MÌNH TẠO hoặc mình Phụ trách CHÍNH;
    //  - department: chỉ Task thuộc phòng ban mình ở / quản lý (trước đây FE cho hiện nút ở MỌI Task -> bấm bị BE từ chối);
    //  - all / Admin: mọi Task.
    // Có quyền xoá nhưng Task ngoài phạm vi -> nút Xoá mờ + lý do (trước đây nút biến mất, dễ tưởng lỗi phân quyền).
    const deleteScope = scope('periodic_tasks.delete');
    const { data: deleteScopeDeptIds } = useQuery({
        queryKey: ['periodic-tasks', 'managed-departments'],
        queryFn: periodicTasksApi.getManagedDepartmentIds,
        enabled: can('periodic_tasks.delete') && deleteScope === 'department',
        staleTime: 5 * 60 * 1000,
    });
    const canDelete = (task: PeriodicTask): boolean | string =>
        periodicTaskDeleteAccess(task, {
            hasPermission: can('periodic_tasks.delete'),
            scope: deleteScope,
            userId: user?.id,
            isAdminRole: user?.role === 'admin',
            scopeDepartmentIds: deleteScopeDeptIds,
        });
    const canManageStatuses = can('periodic_task_statuses.view');
    // Thùng rác (xoá vĩnh viễn Task đã xoá mềm) - 1 permission nhị phân, mặc định chỉ Admin.
    const canTrash = can('periodic_tasks.trash_manage');
    // Phase 5 (PLAN mục 2.9) - 2 permission tách bạch, xem JSDoc đầu file.
    const canApprove = can('periodic_tasks.approve');
    const canEditLocked = can('periodic_tasks.edit_locked');
    // Người giám sát Công việc (nhận thông báo Task không phải của mình) - mặc định chỉ Admin phân.
    const canManageSupervisors = can('periodic_task_supervisors.manage');
    const [supervisorsOpen, setSupervisorsOpen] = useState(false);

    // ---- Cách xem đã lưu (localStorage, theo user) - xem `lib/periodic-tasks/task-page-prefs.ts` ----
    // Layout dashboard chỉ render trang SAU khi đăng nhập đã nạp xong -> `user` có ngay ở lần render đầu, đọc đồng bộ
    // để request đầu tiên đã đúng bộ lọc đã lưu (không bắn 1 request thừa với bộ lọc mặc định).
    const [initialPrefs] = useState(() => readTaskPagePrefs(user?.id));
    const initialQuickRange = initialPrefs.quickRange ? getQuickRange(initialPrefs.quickRange) : getThisWeekRange();

    // ---- Filter (server-side, mirror CustomerFilters) ----
    const [page, setPage] = useState(1);
    const [limit, setLimit] = useState(initialPrefs.limit);
    const [searchInput, setSearchInput] = useState('');
    const search = useDebounce(searchInput, 300);
    const [periodType, setPeriodType] = useState<PeriodType | undefined>(initialPrefs.periodType);
    const [statusId, setStatusId] = useState<number | undefined>(initialPrefs.statusId);
    // ⚠️ MẶC ĐỊNH khi vào trang (yêu cầu chủ dự án - danh sách KHÔNG BAO GIỜ tải toàn
    // bộ để khi Task tăng vẫn nhanh): chỉ Công việc TUẦN NÀY mà MÌNH phụ trách (chính
    // hoặc phụ - BE `assigneeId`). Bỏ chọn Phụ trách để xem của mọi người; khoảng ngày
    // luôn có giá trị (xoá/bỏ chọn => quay về Tuần này, tối đa 93 ngày).
    const [assigneeId, setAssigneeId] = useState<number | undefined>(() => (initialPrefs.mine ? user?.id : undefined));
    // `user` có thể chưa hydrate ở lần render đầu -> gán mặc định ĐÚNG 1 LẦN khi có user.
    const assigneeDefaultedRef = useRef(!!user);
    useEffect(() => {
        if (!assigneeDefaultedRef.current && user) {
            assigneeDefaultedRef.current = true;
            if (readTaskPagePrefs(user.id).mine) setAssigneeId(user.id);
        }
    }, [user]);
    // MỚI (2026-09-28): tách riêng 2 dropdown "Phụ trách chính" / "Phụ trách phụ" (kết hợp AND).
    // Chọn 1 trong 2 => tự bỏ `assigneeId` (chính+phụ mặc định "Của tôi") để 2 kiểu lọc không chồng nhau.
    const [primaryAssigneeId, setPrimaryAssigneeId] = useState<number | undefined>(initialPrefs.primaryAssigneeId);
    const [secondaryAssigneeId, setSecondaryAssigneeId] = useState<number | undefined>(initialPrefs.secondaryAssigneeId);
    const [departmentId, setDepartmentId] = useState<number | undefined>(initialPrefs.departmentId);
    // Chỉ hiện Task QUÁ HẠN (đủ 3 ngày sau hạn kỳ, chưa xong) - lọc ở BE (`overdueOnly`), dùng chung mọi view.
    const [overdueOnly, setOverdueOnly] = useState(initialPrefs.overdueOnly);
    // Thông báo gộp "N công việc quá hạn" (đợt tự động) mở `/cong-viec-dinh-ky?overdue=1` -> bật lọc Quá hạn 1 lần rồi
    // xoá param (F5 / quay lại không bật lại). Không ghi đè bộ lọc đã lưu của người dùng ngoài lần mở này.
    useEffect(() => {
        if (searchParams.get('overdue') !== '1') return;
        void Promise.resolve().then(() => {
            setOverdueOnly(true);
            router.replace(pathname);
        });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [searchParams]);
    // Đã lưu kiểu xem Lịch tháng -> mở đúng tháng hiện tại (khoảng nhanh đã lưu dùng lại khi rời Lịch).
    const [dateRange, setDateRangeRaw] = useState<DateRangeTuple>(() =>
        initialPrefs.view === 'calendar' ? getMonthRange(dayjs()) : initialQuickRange,
    );
    // Mọi thay đổi khoảng ngày đi qua đây: không cho rỗng (=> Tuần này) và không cho
    // vượt giới hạn BE (cắt + báo).
    const setDateRange = (vals: [Dayjs | null, Dayjs | null] | null) => {
        if (!vals?.[0] || !vals?.[1]) {
            setDateRangeRaw(getThisWeekRange());
            return;
        }
        const { range, clamped } = clampRange(vals[0], vals[1]);
        if (clamped) {
            message.warning(`Khoảng thời gian tối đa ${MAX_TASK_RANGE_DAYS} ngày - đã tự thu hẹp lại.`);
        }
        setDateRangeRaw(range);
    };
    // Quick filter đang active = dateRange hiện tại khớp đúng 1 preset (chọn custom => tự bỏ highlight).
    const activeQuickRange = useMemo(() => {
        const found = QUICK_RANGES.find(({ key }) => {
            const [from, to] = getQuickRange(key);
            return dateRange[0].isSame(from, 'day') && dateRange[1].isSame(to, 'day');
        });
        return found?.key ?? null;
    }, [dateRange]);

    // ── Đưa ĐÚNG Task vào tầm nhìn khi tới từ thông báo (PLAN 7.4): chỉ đọc
    // `focus` (ở effect phía trên) là CHƯA ĐỦ - Task đó có thể đang nằm ngoài
    // trang hiện tại hoặc bị các bộ lọc (Trạng thái/Người phụ trách/Phòng
    // ban/khoảng ngày) che mất, nên dù có `rowClassName` tô sáng thì hàng đó
    // cũng không hề xuất hiện trong `tableTasksSorted` để mà tô - đây là phần
    // còn thiếu khiến "task chưa highlight như customer". Lấy chi tiết Task
    // qua `usePeriodicTask`, xoá mọi bộ lọc khác + đặt `dateRange` đúng khoảng
    // kỳ hạn của Task đó (mirror `focusId` của Khách hàng ở `customers/page.tsx`).
    const focusedTaskQuery = usePeriodicTask(focusedTaskId);
    // Chỉ áp dụng reset bộ lọc ĐÚNG 1 LẦN cho mỗi giá trị `focusedTaskId` mới -
    // so `.current !== focusedTaskId` thay vì cờ boolean nên tự "mở khoá" khi
    // người dùng bấm 1 thông báo Task KHÁC (focusedTaskId đổi), không cần
    // effect đọc `focus` ở trên phải biết mà reset hộ.
    const focusFiltersAppliedRef = useRef<number | null>(null);

    useEffect(() => {
        if (!focusedTaskId || focusFiltersAppliedRef.current === focusedTaskId) return;
        if (focusedTaskQuery.isError) {
            // Task đã bị xoá / hết quyền truy cập - báo nhẹ, không tô sáng gì
            // cả (mirror PLAN 7.6 "Không khả dụng").
            focusFiltersAppliedRef.current = focusedTaskId;
            message.warning('Công việc không còn tồn tại hoặc bạn không còn quyền truy cập.');
            clearFocus();
            return;
        }
        const detail = focusedTaskQuery.data;
        if (!detail) return; // đang tải chi tiết Task
        focusFiltersAppliedRef.current = focusedTaskId;
        setSearchInput('');
        setPeriodType(undefined);
        setStatusId(undefined);
        setAssigneeId(undefined);
        setPrimaryAssigneeId(undefined);
        setSecondaryAssigneeId(undefined);
        setDepartmentId(undefined);
        setOverdueOnly(false);
        setPage(1);
        // Task Năm dài hơn giới hạn 93 ngày -> cắt còn cửa sổ đầu Kỳ hạn (vẫn chứa Task).
        setDateRange([dayjs(detail.periodStartDate), dayjs(detail.periodEndDate)]);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [focusedTaskId, focusedTaskQuery.data, focusedTaskQuery.isError]);

    const filters = useMemo(
        () => ({
            page,
            limit,
            search: search || undefined,
            periodType,
            statusId,
            assigneeId,
            primaryAssigneeId,
            secondaryAssigneeId,
            departmentId,
            overdueOnly: overdueOnly || undefined,
            dateFrom: dateRange[0].format('YYYY-MM-DD'),
            dateTo: dateRange[1].format('YYYY-MM-DD'),
        }),
        [page, limit, search, periodType, statusId, assigneeId, primaryAssigneeId, secondaryAssigneeId, departmentId, overdueOnly, dateRange],
    );

    // ---- Phase 8 (PLAN mục Phase 8) - View switcher ----
    // 'table' giữ NGUYÊN giao diện gốc (Phase 1-7, có phân trang server-side)
    // - 3 view còn lại (Agenda/Kanban/Calendar) không phân trang (mirror
    // Kanban/Calendar thông thường - xem 1 view của TẤT CẢ Task khớp filter,
    // không cắt trang), nên dùng 1 query RIÊNG với `limit` lớn hơn hẳn thay
    // vì tái dùng `filters` (vốn có `page`/`limit` nhỏ cho Table). Chỉ BẬT
    // đúng 1 trong 2 query tại 1 thời điểm (`enabled`) - tránh gọi cả 2 API
    // song song khi người dùng chỉ đang xem 1 view.
    const [view, setView] = useState<'table' | 'agenda' | 'kanban' | 'calendar' | 'trash'>(initialPrefs.view);
    const rangeBeforeCalendarRef = useRef<DateRangeTuple | null>(initialPrefs.view === 'calendar' ? initialQuickRange : null);
    // Nút thao tác chỉ-icon: 1 toggle DUY NHẤT cho mọi view (Bảng/Ngày/Kanban), mặc định BẬT.
    // Tách biệt hoàn toàn với chế độ mật độ card Kanban (Tự động/Mở rộng/Thu gọn).
    const [iconActions, setIconActions] = useState(initialPrefs.iconActions);
    // Chỉ cho view 'agenda' (Xem theo Ngày): bật = 1 bảng chung có cột NGÀY thay vì panel gập theo ngày.
    const [agendaDayColumn, setAgendaDayColumn] = useState(initialPrefs.agendaDayColumn);
    // Số feedback GẦN NHẤT hiện ở cột FEEDBACK (nhớ theo trình duyệt). Toàn bộ xem trong Modal Feedback.
    const [feedbackLimit, setFeedbackLimitState] = useState<number>(() => {
        try {
            const v = Number(typeof window !== 'undefined' ? window.localStorage.getItem('pt-feedback-limit') : NaN);
            return (FEEDBACK_LIMIT_OPTIONS as readonly number[]).includes(v) ? v : DEFAULT_FEEDBACK_LIMIT;
        } catch {
            return DEFAULT_FEEDBACK_LIMIT;
        }
    });
    const setFeedbackLimit = (v: number) => {
        setFeedbackLimitState(v);
        try {
            window.localStorage.setItem('pt-feedback-limit', String(v));
        } catch {
            /* trình duyệt chặn storage - chỉ giữ trong phiên */
        }
    };
    // ---- Ghi lại cách xem mỗi khi đổi (localStorage theo user) ----
    // KHÔNG ghi khi đang mở 1 Task từ thông báo / Lịch sử (`?focus=` tự xoá bộ lọc - không được đè cài đặt của người
    // dùng). Thùng rác là chế độ tạm -> giữ kiểu xem trước đó. Lịch tháng: nhớ khoảng nhanh trước khi vào Lịch.
    const lastSavedViewRef = useRef<TaskPageView>(initialPrefs.view);
    useEffect(() => {
        if (!user?.id || focusedTaskId) return;
        if (view !== 'trash') lastSavedViewRef.current = view;
        const rangeForPrefs = view === 'calendar' ? rangeBeforeCalendarRef.current ?? dateRange : dateRange;
        const quickRange =
            QUICK_RANGES.find(({ key }) => {
                const [from, to] = getQuickRange(key);
                return rangeForPrefs[0].isSame(from, 'day') && rangeForPrefs[1].isSame(to, 'day');
            })?.key ?? null;
        writeTaskPagePrefs(user.id, {
            mine: assigneeId === user.id,
            periodType,
            statusId,
            primaryAssigneeId,
            secondaryAssigneeId,
            departmentId,
            overdueOnly,
            quickRange,
            view: lastSavedViewRef.current,
            iconActions,
            agendaDayColumn,
            limit,
        });
    }, [user?.id, focusedTaskId, assigneeId, periodType, statusId, primaryAssigneeId, secondaryAssigneeId, departmentId, overdueOnly, dateRange, view, iconActions, agendaDayColumn, limit]);

    // Mobile (< 992px): thẻ dọc thay bảng cuộn ngang, bộ lọc thu gọn, bỏ các switch chỉ có nghĩa ở desktop.
    const isMobile = useIsMobile();
    const [filtersOpen, setFiltersOpen] = useState(false);

    const { data, isLoading, isFetching } = usePeriodicTasks(filters, view === 'table');
    const tasks = data?.data ?? [];

    // 3 view không phân trang giờ TẢI DẦN (infinite): chỉ lấy `VIEW_PAGE_SIZE` Task đầu của ĐÚNG khoảng ngày đang
    // chọn, trang sau chỉ tải khi cuộn tới / bấm "Tải thêm" (xem `LoadMoreBar`). Trước đây mỗi lần vào view tải
    // thẳng 100 Task (tối đa BE cho phép: `PeriodicTaskFiltersDto.limit` @Max(100) - giữ nguyên, không đổi BE).
    // [AGENT] OLD CODE (giữ để rollback): limit: 100 + usePeriodicTasks(nonTableFilters, ...) 1 trang duy nhất.
    // Lịch tháng cần thấy nhiều ô cùng lúc nên mỗi lần tải nhiều hơn (CALENDAR_PAGE_SIZE).
    const viewPageSize = view === 'calendar' ? CALENDAR_PAGE_SIZE : VIEW_PAGE_SIZE;
    const nonTableFilters = useMemo(
        () => ({
            limit: viewPageSize,
            search: search || undefined,
            periodType,
            statusId,
            assigneeId,
            primaryAssigneeId,
            secondaryAssigneeId,
            departmentId,
            overdueOnly: overdueOnly || undefined,
            dateFrom: dateRange[0].format('YYYY-MM-DD'),
            dateTo: dateRange[1].format('YYYY-MM-DD'),
        }),
        [viewPageSize, search, periodType, statusId, assigneeId, primaryAssigneeId, secondaryAssigneeId, departmentId, overdueOnly, dateRange],
    );
    const {
        data: viewData,
        isLoading: viewLoading,
        isFetching: viewFetching,
        isFetchingNextPage: viewFetchingMore,
        hasNextPage: viewHasMore,
        fetchNextPage: viewFetchMore,
    } = usePeriodicTasksInfinite(nonTableFilters, view !== 'table' && view !== 'trash');
    const viewTasks = useMemo(() => flattenTaskPages(viewData?.pages), [viewData]);

    // `total` lấy từ trang mới nhất (BE tính lại mỗi trang) - luôn đúng nhất sau khi có Task mới chen vào.
    const viewTotal = viewData?.pages[viewData.pages.length - 1]?.total ?? 0;
    const loadMoreView = useCallback(() => {
        if (viewHasMore && !viewFetchingMore) void viewFetchMore();
    }, [viewHasMore, viewFetchingMore, viewFetchMore]);
    // Đang tải TRANG TIẾP thì giữ nguyên danh sách (không nháy skeleton toàn view).
    const viewBusy = viewLoading || (viewFetching && !viewFetchingMore);

    // Phase 8 (yêu cầu chủ dự án 2026-09-15): UI "nối/xếp hàng" các Task đã
    // liên kết (Phase 2 - `periodic_task_links`). Chỉ tra cạnh liên kết
    // trong đúng danh sách Task đang hiển thị Ở VIEW HIỆN TẠI (`tasks` cho
    // Bảng, `viewTasks` cho 3 view còn lại) - 1 API DUY NHẤT/lần đổi view
    // hoặc đổi filter (không gọi lặp theo từng Task, xem JSDoc
    // `useTaskLinksAmong`). Task nằm ngoài danh sách đang tải (khác trang/
    // khác filter) sẽ KHÔNG được nối trực quan - chấp nhận được vì đây là
    // tính năng trang trí, không phải nguồn dữ liệu chính thức (BE trả đúng
    // Phase 2 `getChildren`/`getParents`/`rollup` mới là nguồn thật).
    const currentViewTasks = view === 'table' ? tasks : viewTasks;
    const currentViewTaskIds = useMemo(() => currentViewTasks.map((t) => t.id), [currentViewTasks]);
    const { data: linksData } = useTaskLinksAmong(currentViewTaskIds, currentViewTaskIds.length > 0);
    const chains = useMemo(() => buildTaskLinkChains(linksData?.edges ?? []), [linksData]);
    const currentViewTasksById = useMemo(() => new Map(currentViewTasks.map((t) => [t.id, t])), [currentViewTasks]);
    // Task trong chuỗi nhưng đang bị bộ lọc ẩn -> lấy thông tin gọn từ `nodes` do BE (expand) trả về.
    const linkNodesById = useMemo(() => new Map((linksData?.nodes ?? []).map((n) => [n.id, n])), [linksData]);
    const resolveChainTask = (taskId: number) => currentViewTasksById.get(taskId) ?? linkNodesById.get(taskId);
    const tableTasksSorted = useMemo(() => sortTasksByChain(tasks, chains), [tasks, chains]);
    // Phase 8 (yêu cầu chủ dự án 2026-09-15): đường nối chuỗi ở Bảng phải
    // giống Agenda (đường kẻ dọc liên tục + chấm tròn), KHÔNG còn viền trái
    // màu như trước - xem JSDoc `getChainRunFlags()`.
    const chainRunFlags = useMemo(
        () => getChainRunFlags(tableTasksSorted, chains, linksData?.edges ?? []),
        [tableTasksSorted, chains, linksData],
    );

    // Cuộn tới đúng hàng SAU KHI bảng đã tải xong dữ liệu khớp bộ lọc mới ở
    // trên (mirror `customers/page.tsx` §PLAN 7.5: "dữ liệu tải xong → tìm
    // [data-row-key] → scrollIntoView"). Bảng Task không có Drawer che nên
    // không cần xử lý thêm cho trường hợp đang mở Modal.
    useEffect(() => {
        if (!focusedTaskId || isLoading || isFetching) return;
        if (!tableTasksSorted.some((t) => t.id === focusedTaskId)) return;
        const el = document.querySelector(`[data-row-key="${focusedTaskId}"]`);
        el?.scrollIntoView({ block: 'center', behavior: 'smooth' });
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [focusedTaskId, isLoading, isFetching, tableTasksSorted]);

    const { statuses } = usePeriodicTaskStatuses();
    const { departments } = useDepartments();
    const { users } = useUsersList();

    // Dropdown theo SCOPE: filter bar theo `view`; modal Tạo theo `create`, modal Sửa theo `edit`
    // (scope department => chỉ người/phòng ban thuộc phòng ban mình quản lý; BE vẫn chặn 403).
    const { filterUsers, filterDepartments } = usePeriodicTaskAssignScope();
    const filterUsersView = useMemo(() => filterUsers(users as any[], 'periodic_tasks.view'), [filterUsers, users]);
    const filterDepartmentsView = useMemo(() => filterDepartments(departments, 'periodic_tasks.view'), [filterDepartments, departments]);

    // Phase 5: `lockedById` KHÔNG kèm object quan hệ từ BE (xem JSDoc
    // `PeriodicTask.lockedById` ở periodic-tasks.api.ts) - tự tra tên qua
    // `users` đã có sẵn ở đây.
    const userNameById = useMemo(() => {
        const map = new Map<number, string>();
        for (const u of users as Array<{ id: number; name: string }>) map.set(u.id, u.name);
        return map;
    }, [users]);

    // Avatar + Tag Vai trò/Phòng ban cho dropdown "Người phụ trách chính" -
    // mirror ĐÚNG `renderUserOption` ở CustomerFilters.tsx/chia-data/page.tsx
    // (cùng nguồn useUsersList() đã JOIN department/position, chỉ thiếu Tag
    // màu nên trước đây hiện tên trơn, không đồng bộ với các dropdown khác).
    const { getRoleColor } = useRoleColorMap();
    const { roleColors: allRoles } = useRoleColors();
    const roleNameMap = new Map(allRoles.map((r) => [r.code, r.name]));
    const getRoleName = (code?: string) => (code ? roleNameMap.get(code) || code : '');
    const tagStyle: { fontSize: number; lineHeight: string; padding: string; margin: number } = { fontSize: 10, lineHeight: '16px', padding: '0 4px', margin: 0 };
    const renderUserOption = (option: { data: { user: any } }) => {
        const u = option.data.user;
        return (
            <Space size={4} align="center">
                <Avatar size={20} style={{ backgroundColor: getRoleColor(u.role), fontSize: 11, flexShrink: 0 }}>
                    {u.name?.[0]?.toUpperCase()}
                </Avatar>
                <span style={{ fontSize: 13 }}>{u.name}</span>
                {u.role && (
                    <Tag style={tagStyle} color={getRoleColor(u.role)}>{getRoleName(u.role)}</Tag>
                )}
                {u.department?.name && (
                    <Tag style={tagStyle} color={resolveEntityColor(u.department.color)}>{u.department.name}</Tag>
                )}
                {u.position?.name && (
                    <Tag style={tagStyle} color={resolveEntityColor(u.position.color)}>{u.position.name}</Tag>
                )}
            </Space>
        );
    };

    const createMutation = useCreatePeriodicTask();
    // Guard checklist: đổi status trong form Sửa cũng được BE hỏi xác nhận (409) -> hook hiện hộp thoại rồi mới lưu.
    const updateMutation = useGuardedUpdatePeriodicTask();
    // Sửa nhanh từng ô ở bảng "Xem theo Ngày" (không qua Modal Sửa).
    const inlineSave = useInlineTaskSave();
    const deleteMutation = useDeletePeriodicTask();

    // Reset về trang 1 khi đổi filter (trừ chính page) để tránh trang trống.
    useEffect(() => {
        setPage(1);
    }, [search, periodType, statusId, assigneeId, primaryAssigneeId, secondaryAssigneeId, departmentId, overdueOnly, dateRange]);

    // ---- Modal Thêm/Sửa ----
    const [modalOpen, setModalOpen] = useState(false);
    const [editingTask, setEditingTask] = useState<PeriodicTask | null>(null);
    const [form] = Form.useForm();

    // Gắn Khách hàng NGAY TRONG Modal Tạo/Sửa (yêu cầu chủ dự án 2026-09-15) -
    // dùng CHUNG 1 khối state cho cả 2 chế độ, khác nhau ở cách LƯU:
    //  - Tạo mới: Task chưa có id -> gọi `POST /:id/customers` SAU KHI tạo
    //    Task thành công (không thể gộp vào `CreatePeriodicTaskDto`, BE
    //    không nhận `customerIds` ở endpoint đó).
    //  - Sửa: Task đã có sẵn `linkedCustomers` (fetch riêng qua
    //    `usePeriodicTask` vì `task` từ danh sách KHÔNG có field này) - so
    //    sánh (diff) danh sách gốc với danh sách người dùng vừa chỉnh để
    //    biết cần THÊM (`addCustomers`) hay GỠ (`removeCustomer`, không có
    //    endpoint gỡ hàng loạt nên gọi riêng từng cái).
    // Gắn Khách hàng cần CẢ 2 quyền: `periodic_tasks.link_customer` VÀ `customers.view`
    // (BE addCustomers/removeCustomer 403 nếu thiếu 1 trong 2; ô tìm gọi GET /customers
    // cũng cần customers.view). Thiếu 1 -> ẩn hẳn UI + không fetch.
    const canViewCustomers = can('customers.view');
    const canLinkCustomer = can('periodic_tasks.link_customer') && canViewCustomers;
    const [customerIds, setCustomerIds] = useState<number[]>([]);
    // Chỉ có ý nghĩa ở chế độ Sửa - danh sách Customer ĐÃ gắn lúc mở modal,
    // dùng để diff lúc lưu. Rỗng ở chế độ Tạo mới (không có gì để diff).
    const [originalCustomerIds, setOriginalCustomerIds] = useState<number[]>([]);
    const [customerSearchInput, setCustomerSearchInput] = useState('');
    const debouncedCustomerSearch = useDebounce(customerSearchInput, 300);
    // Bộ lọc nhanh (Nguồn/Trạng thái/Sales phụ trách) - MỚI (2026-09-16, yêu
    // cầu chủ dự án: search tên/SĐT trần khó tìm khi nhiều Khách hàng trùng
    // tên) - xem JSDoc đầy đủ ở `customer-quick-filter.tsx`. Reset về rỗng
    // mỗi lần mở modal (tại `openModal`/`resetCustomerLinkState` bên dưới)
    // để không giữ lọc cũ từ Task trước sang Task khác.
    const [customerQuickFilters, setCustomerQuickFilters] = useState<CustomerQuickFilters>(EMPTY_CUSTOMER_QUICK_FILTERS);
    // BUG THẬT đã gặp (2026-09-15, xem WORKFLOW_LOG): thiếu `enabled` khiến
    // hook này gọi `GET /customers` ngay lúc mount trang, kể cả khi user
    // KHÔNG có `periodic_tasks.link_customer` (vd role chỉ bật mỗi Công việc
    // định kỳ) - Backend trả 403 đúng RBAC nhưng FE toast lỗi lặp lại liên
    // tục vì không có gì chặn request. Chỉ bật query khi user thực sự có
    // quyền gắn Khách hàng.
    const { data: customerSearchData, isLoading: customerSearchLoading } = useCustomers(
        {
            page: 1,
            limit: 20,
            search: debouncedCustomerSearch || undefined,
            source: customerQuickFilters.source,
            status: customerQuickFilters.status,
            salesUserId: customerQuickFilters.salesUserId,
            dateFrom: customerQuickFilters.dateFrom,
            dateTo: customerQuickFilters.dateTo,
        },
        // [PERF] CHỈ tải khi modal Thêm/Sửa đang mở (ô chọn Khách hàng nằm trong modal). Trước: tải ngay lúc mount
        // trang => mỗi lần F5 thêm 1 `GET /customers` (cpu ~100-180ms, nặng nhất trong chuỗi request khi vào trang).
        // [AGENT] OLD CODE (giữ lại để rollback): canLinkCustomer,
        canLinkCustomer && modalOpen,
    );
    // Chi tiết Task đang Sửa (CHỈ fetch khi đang Sửa - `usePeriodicTask` tự
    // tắt query khi id là `null`) - nguồn duy nhất có `linkedCustomers`.
    const { data: editingTaskDetail, isLoading: editingTaskDetailLoading } = usePeriodicTask(
        editingTask?.id ?? null,
    );
    const editingLinkedCustomers = editingTaskDetail?.linkedCustomers;

    // Danh sách Customer "đã biết tên" để hiện label đúng trong Select, GỘP
    // từ 2 nguồn: kết quả search hiện tại + Customer đã gắn sẵn lúc Sửa (nếu
    // không gộp, mở modal Sửa lên sẽ hiện toàn ID trần vì Customer đã gắn
    // thường KHÔNG nằm trong 20 kết quả search mặc định/rỗng).
    const [knownCustomers, setKnownCustomers] = useState<Record<number, Customer>>({});
    useEffect(() => {
        const toMerge = [...(customerSearchData?.data ?? []), ...(editingLinkedCustomers ?? [])];
        if (toMerge.length === 0) return;
        setKnownCustomers((prev) => {
            const next = { ...prev };
            let changed = false;
            for (const c of toMerge) {
                if (next[c.id] !== c) {
                    next[c.id] = c;
                    changed = true;
                }
            }
            return changed ? next : prev;
        });
    }, [customerSearchData, editingLinkedCustomers]);

    // Nạp `customerIds`/`originalCustomerIds` từ dữ liệu THẬT ngay khi Task
    // đang Sửa tải xong (async - không thể set đồng bộ lúc bấm nút Sửa).
    // ⚠️ FIX BUG SYNC (báo cáo qua ảnh: modal Sửa hiện "Chưa gắn Khách hàng"/"Chưa có Phụ trách phụ"
    // trong khi modal Liên kết vẫn thấy đủ): `editingTask` KHÔNG bao giờ về `null` khi đóng modal Sửa,
    // và react-query giữ NGUYÊN reference `linkedCustomers`/`secondaryAssignees` (structural sharing)
    // khi dữ liệu không đổi -> mở Sửa lại đúng Task đó, `openEditModal()` reset state về [] nhưng
    // effect KHÔNG chạy lại (deps không đổi) nên state kẹt rỗng. Thêm `modalOpen` vào điều kiện + deps
    // để MỖI LẦN mở modal đều nạp lại từ dữ liệu cache/thật.
    useEffect(() => {
        if (modalOpen && editingTask && editingLinkedCustomers) {
            const ids = editingLinkedCustomers.map((c) => c.id);
            setCustomerIds(ids);
            setOriginalCustomerIds(ids);
        }
    }, [modalOpen, editingTask, editingLinkedCustomers]);

    // ⚠️ FIX BUG THẬT (2026-09-16, báo cáo trực tiếp qua ảnh chụp "Lọc Khách
    // hàng ... chưa có tác dụng"): TRƯỚC ĐÂY options của Select "Tìm để gắn"
    // lấy từ `knownCustomers` (Object.values) - biến này CHỈ ĐƯỢC CỘNG DỒN
    // (xem effect merge ở trên), không bao giờ bớt đi, nên MỌI Khách hàng
    // từng xuất hiện trong bất kỳ lượt search nào trước đó (trước khi bật bộ
    // lọc Nguồn/Trạng thái/Sales/Ngày) vẫn tiếp tục hiện trong dropdown dù đã
    // đổi bộ lọc -> đổi bộ lọc trông như "không có tác dụng" vì danh sách
    // không co lại. Đổi sang lấy TRỰC TIẾP từ `customerSearchData` (kết quả
    // search/lọc HIỆN TẠI của server) - `knownCustomers` vẫn giữ nguyên vai
    // trò cũ (tra tên cho `SimpleList` các Khách hàng ĐÃ gắn/Phụ trách phụ ở
    // dưới, những Khách hàng này có thể không còn khớp bộ lọc hiện tại nhưng
    // vẫn cần hiện tên đúng).
    const { statuses: customerStatusesForOption } = useCustomerStatuses();
    const customerStatusByCode = useMemo(
        () => new Map(customerStatusesForOption.map((s) => [s.code, s])),
        [customerStatusesForOption],
    );
    const renderCustomerOptionWithStatus = (option: { data: { customer: Customer } }) =>
        renderCustomerOption(option, customerStatusByCode);
    const customerSelectOptions = (customerSearchData?.data ?? []).map((c) => ({
        value: c.id,
        label: customerPlainLabel(c),
        customer: c,
    }));
    const addTaskCustomersMutation = useAddTaskCustomers();
    const removeTaskCustomerMutation = useRemoveTaskCustomer();
    // Select "Tìm để gắn" chỉ giữ lựa chọn TẠM (chưa vào danh sách chính
    // thức `customerIds`) - bấm "Gán" mới gộp vào, mirror ĐÚNG UX 2 bước
    // (chọn -> Gán) của `TaskLinksModal.tsx` (yêu cầu chủ dự án 2026-09-15:
    // Select multiple 1 khối cũ khó dùng, đổi sang list + ô tìm riêng).
    const [pendingCustomerIdsToAdd, setPendingCustomerIdsToAdd] = useState<number[]>([]);

    // ---- Phụ trách phụ NGAY TRONG Modal Tạo/Sửa (yêu cầu chủ dự án
    // 2026-09-15) - trước đây (Phase 4) CỐ TÌNH không đưa vào modal này, chỉ
    // quản lý được sau khi Task đã tồn tại qua nút "Liên kết" (xem JSDoc cũ
    // ở `TaskLinksModal.tsx`) - nay thêm vào đây, dùng lại ĐÚNG cơ chế
    // diff-on-save như Customer ở trên (Task chưa tồn tại lúc Tạo mới thì
    // không thể gọi `POST .../secondary-assignees` ngay, phải đợi có `id`).
    const [secondaryAssigneeIds, setSecondaryAssigneeIds] = useState<number[]>([]);
    const [originalSecondaryAssigneeIds, setOriginalSecondaryAssigneeIds] = useState<number[]>([]);
    const [pendingSecondaryUserIds, setPendingSecondaryUserIds] = useState<number[]>([]);
    const editingSecondaryAssignees = editingTaskDetail?.secondaryAssignees;
    const addSecondaryMutation = useAddTaskSecondaryAssignee();
    const removeSecondaryMutation = useRemoveTaskSecondaryAssignee();
    // Loại người đang được chọn làm "Người phụ trách chính" khỏi ứng viên
    // Phụ trách phụ - 1 người không thể vừa chính vừa phụ (BE cũng chặn,
    // đây chỉ là lọc trước cho gọn, mirror `secondaryCandidates` ở
    // `TaskLinksModal.tsx`). Dùng `Form.useWatch` vì đây là field CÓ đăng ký
    // trong `form` (`name="primaryAssigneeId"`), khác `customerIds`/
    // `secondaryAssigneeIds` là state ngoài form.
    const watchedPrimaryAssigneeId = Form.useWatch('primaryAssigneeId', form);

    // Cùng lý do với effect nạp `customerIds` phía trên: chạy lại mỗi lần mở modal Sửa.
    useEffect(() => {
        if (modalOpen && editingTask && editingSecondaryAssignees) {
            const ids = editingSecondaryAssignees.map((u) => u.id);
            setSecondaryAssigneeIds(ids);
            setOriginalSecondaryAssigneeIds(ids);
        }
    }, [modalOpen, editingTask, editingSecondaryAssignees]);

    const openCreateModal = () => {
        setEditingTask(null);
        form.resetFields();
        // Mặc định Người phụ trách chính = chính mình (sửa tự do). Phòng ban để trống -> BE tự
        // lấy theo phòng ban của người phụ trách chính (xem tooltip field "Phòng ban").
        form.setFieldsValue({ periodType: 'daily', color: '#1890ff', primaryAssigneeId: user?.id });
        setCustomerIds([]);
        setOriginalCustomerIds([]);
        setCustomerSearchInput('');
        setCustomerQuickFilters(EMPTY_CUSTOMER_QUICK_FILTERS);
        setPendingCustomerIdsToAdd([]);
        setSecondaryAssigneeIds([]);
        setOriginalSecondaryAssigneeIds([]);
        setPendingSecondaryUserIds([]);
        setModalOpen(true);
    };

    const openEditModal = (task: PeriodicTask) => {
        // Bấm sang Task KHÁC (nút Sửa ở dòng khác, Agenda/Kanban/Lịch tháng)
        // thì bỏ highlight cũ - đúng hàng "bấm hàng khác" trong PLAN 7.5,
        // mirror `onRow`/`onRowClick` của bảng Khách hàng.
        if (task.id !== focusedTaskId) clearFocus();
        setEditingTask(task);
        // FIX warning "There may be circular references" (rc-component isEqual): Task 1 ngày
        // (daily) khiến RangePicker giữ CÙNG 1 instance dayjs cho cả 2 đầu `periodRange`; lần
        // mở Sửa kế tiếp, `setFieldsValue` deepEqual(giá trị cũ, mới) gặp lại instance đó ->
        // báo giả "circular". Xoá giá trị cũ trước (mirror `openCreateModal`) để không so sánh.
        form.resetFields();
        form.setFieldsValue({
            title: task.title,
            description: task.description ?? undefined,
            periodType: task.periodType,
            periodRange: [dayjs(task.periodStartDate), dayjs(task.periodEndDate)],
            periodEndTime: task.periodEndTime ? dayjs(`2000-01-01T${task.periodEndTime}`) : undefined,
            statusId: task.statusId,
            primaryAssigneeId: task.primaryAssigneeId,
            departmentId: task.departmentId ?? undefined,
            note: task.note ?? undefined,
            productLink: task.productLink ?? undefined,
            color: task.color ?? '#1890ff',
        });
        // Rỗng tạm thời - `useEffect` phía trên tự nạp lại đúng giá trị NGAY
        // KHI `usePeriodicTask(task.id)` tải xong `linkedCustomers`/
        // `secondaryAssignees` thật.
        setCustomerIds([]);
        setOriginalCustomerIds([]);
        setCustomerSearchInput('');
        setCustomerQuickFilters(EMPTY_CUSTOMER_QUICK_FILTERS);
        setPendingCustomerIdsToAdd([]);
        setSecondaryAssigneeIds([]);
        setOriginalSecondaryAssigneeIds([]);
        setPendingSecondaryUserIds([]);
        setModalOpen(true);
    };

    // C-TASK-11: double-click "Lưu"/OK hoặc Enter liên tiếp trước khi `confirmLoading` kịp render -> 2 lần POST = 2 Task
    // trùng (hoặc 2 PATCH + 2 lượt gán phụ trách phụ). Cờ đồng bộ chặn lượt thứ 2 tới khi lượt đầu xong.
    const submitGuard = useInFlightGuard();
    const handleSubmit = async () => {
        if (!submitGuard.tryStart()) return;
        let handedOff = false;
        try {
            const values = await form.validateFields();
            const { periodRange, periodEndTime, ...rest } = values;
            const payload: CreatePeriodicTaskPayload = {
                ...rest,
                // Bỏ trống giờ -> không gửi, BE mặc định 23:59 khi tạo (khi sửa thì giữ nguyên giờ cũ).
                periodEndTime: periodEndTime ? periodEndTime.format('HH:mm') : undefined,
                periodStartDate: periodRange[0].format('YYYY-MM-DD'),
                periodEndDate: periodRange[1].format('YYYY-MM-DD'),
            };

            // ⚠️ FIX BUG THẬT (báo cáo 2026-09-24): người dùng chọn Khách
            // hàng/Phụ trách phụ trong ô tìm rồi bấm "Lưu" LUÔN mà QUÊN bấm
            // "Gán" trước - lựa chọn TẠM (`pendingCustomerIdsToAdd`/
            // `pendingSecondaryUserIds`) không hề nằm trong `customerIds`/
            // `secondaryAssigneeIds` nên bị mất hoàn toàn (không có gì để
            // diff/gửi lên BE). Coi bấm "Lưu" như tự động "Gán" nốt phần
            // đang chọn dở trước khi diff, để không phụ thuộc việc người
            // dùng có nhớ bấm "Gán" hay không.
            const finalCustomerIds = Array.from(new Set([...customerIds, ...pendingCustomerIdsToAdd]));
            // C-TASK-6: "chính khác phụ" - người vừa chọn làm Phụ trách chính bị loại khỏi danh sách phụ (BE tự gỡ dòng
            // phụ của người đó khi đổi chính). [AGENT] OLD CODE: Array.from(new Set([...secondaryAssigneeIds, ...pendingSecondaryUserIds]))
            const secondaryDiff = diffSecondaryAssignees({
                original: editingTask ? originalSecondaryAssigneeIds : [],
                selected: secondaryAssigneeIds,
                pending: pendingSecondaryUserIds,
                primaryId: payload.primaryAssigneeId ?? editingTask?.primaryAssigneeId,
            });
            const finalSecondaryAssigneeIds = secondaryDiff.final;

            if (editingTask) {
                const editingTaskId = editingTask.id;
                handedOff = true;
                updateMutation.mutate(
                    { id: editingTaskId, data: payload, title: payload.title },
                    {
                        onCancel: () => submitGuard.finish(),
                        onSuccess: () => {
                            submitGuard.finish();
                            message.success('Đã cập nhật Công việc định kỳ');
                            // Diff Customer đã chọn với danh sách gốc lúc mở modal
                            // (chỉ thực hiện khi CÓ quyền `link_customer` - nếu
                            // không có quyền, field bị ẩn nên 2 mảng luôn giống
                            // nhau [], không có gì để gọi).
                            if (canLinkCustomer) {
                                const toAdd = finalCustomerIds.filter((id) => !originalCustomerIds.includes(id));
                                const toRemove = originalCustomerIds.filter((id) => !finalCustomerIds.includes(id));
                                if (toAdd.length > 0) {
                                    addTaskCustomersMutation.mutate(
                                        { taskId: editingTaskId, customerIds: toAdd },
                                        {
                                            onError: (err) => message.error(getApiErrorMessage(err, 'Gắn thêm Khách hàng thất bại')),
                                        },
                                    );
                                }
                                toRemove.forEach((customerId) => {
                                    removeTaskCustomerMutation.mutate(
                                        { taskId: editingTaskId, customerId },
                                        {
                                            onError: (err) => message.error(getApiErrorMessage(err, 'Gỡ 1 Khách hàng thất bại')),
                                        },
                                    );
                                });
                            }
                            // Diff Phụ trách phụ tương tự Customer ở trên (chỉ
                            // khác: mỗi lần gọi API chỉ nhận 1 userId, KHÔNG có
                            // batch - mirror `handleAddSecondary`/
                            // `handleRemoveSecondary` ở `TaskLinksModal.tsx`).
                            // Luôn thực hiện khi `canEdit` (không có permission
                            // ẩn riêng như `link_customer` - xem JSDoc đầu
                            // `TaskLinksModal.tsx`).
                            if (canEdit) {
                                const secondaryToAdd = secondaryDiff.toAdd;
                                const secondaryToRemove = secondaryDiff.toRemove;
                                secondaryToAdd.forEach((userId) => {
                                    addSecondaryMutation.mutate(
                                        { taskId: editingTaskId, userId },
                                        {
                                            onError: (err) => message.error(getApiErrorMessage(err, 'Thêm 1 Phụ trách phụ thất bại')),
                                        },
                                    );
                                });
                                secondaryToRemove.forEach((userId) => {
                                    removeSecondaryMutation.mutate(
                                        { taskId: editingTaskId, userId },
                                        {
                                            onError: (err) => message.error(getApiErrorMessage(err, 'Gỡ 1 Phụ trách phụ thất bại')),
                                        },
                                    );
                                });
                            }
                            setModalOpen(false);
                        },
                        onError: (err: any) => {
                            submitGuard.finish();
                            message.error(err?.response?.data?.message || 'Cập nhật thất bại');
                        },
                    },
                );
            } else {
                handedOff = true;
                createMutation.mutate(payload, {
                    onSettled: () => submitGuard.finish(),
                    onSuccess: (newTask) => {
                        message.success('Đã tạo Công việc định kỳ mới');
                        // Gắn Khách hàng đã chọn (nếu có) NGAY SAU KHI tạo -
                        // BE không nhận `customerIds` trong `POST /periodic-tasks`,
                        // phải gọi tiếp `POST /:id/customers` với id vừa tạo.
                        if (canLinkCustomer && finalCustomerIds.length > 0) {
                            addTaskCustomersMutation.mutate(
                                { taskId: newTask.id, customerIds: finalCustomerIds },
                                {
                                    onError: (err) =>
                                        message.error(
                                            getApiErrorMessage(
                                                err,
                                                'Tạo Công việc thành công nhưng gắn Khách hàng thất bại - vào "Liên kết" để gắn lại',
                                            ),
                                        ),
                                },
                            );
                        }
                        // Gán Phụ trách phụ đã chọn (nếu có) NGAY SAU KHI tạo -
                        // cùng lý do với Customer ở trên (BE không nhận field
                        // này trong `POST /periodic-tasks`), gọi tuần tự từng
                        // người (endpoint chỉ nhận 1 userId/lần).
                        if (canEdit && finalSecondaryAssigneeIds.length > 0) {
                            finalSecondaryAssigneeIds.forEach((userId) => {
                                addSecondaryMutation.mutate(
                                    { taskId: newTask.id, userId },
                                    {
                                        onError: (err) =>
                                            message.error(
                                                getApiErrorMessage(
                                                    err,
                                                    'Tạo Công việc thành công nhưng gắn Phụ trách phụ thất bại - vào "Liên kết" để gắn lại',
                                                ),
                                            ),
                                    },
                                );
                            });
                        }
                        setModalOpen(false);
                    },
                    onError: (err: any) => {
                        message.error(err?.response?.data?.message || 'Tạo thất bại');
                    },
                });
            }
        } catch {
            // lỗi validate form - antd tự hiển thị
        } finally {
            if (!handedOff) submitGuard.finish();
        }
    };

    // ---- Modal Liên kết & Tiến độ (Phase 2) ----
    const [linkingTask, setLinkingTask] = useState<PeriodicTask | null>(null);
    // Nút "Khách hàng (N)" -> modal mini table Khách hàng liên quan (chỉ xem).
    const [customersTask, setCustomersTask] = useState<PeriodicTask | null>(null);
    // Phase 6 (PLAN mục 6) - checklist con kiểu Trello, mở qua `TaskChecklistModal`
    // riêng (không nhét vào `TaskLinksModal`), xem JSDoc file đó.
    const [checklistingTask, setChecklistingTask] = useState<PeriodicTask | null>(null);
    // Modal Checklist dùng BẢN MỚI NHẤT của Task từ danh sách (đã refetch sau khi Guard đổi status) thay vì bản chụp
    // lúc bấm mở -> Guard "đã xong?/làm tiếp?" luôn hỏi theo đúng status hiện tại, không hỏi lặp.
    const liveChecklistTask = useMemo(() => {
        if (!checklistingTask) return null;
        const id = checklistingTask.id;
        return (data?.data ?? []).find((t) => t.id === id) ?? viewTasks.find((t) => t.id === id) ?? checklistingTask;
    }, [checklistingTask, data, viewTasks]);
    // Phase 7 (CUỐI, PLAN mục 6) - xem lịch sử audit riêng qua `TaskAuditLogsModal`,
    // mirror 2 state trên (không phải hành động sửa, chỉ xem).
    const [auditingTask, setAuditingTask] = useState<PeriodicTask | null>(null);

    // ---- Modal Xoá (đơn giản - CHỈ Admin, không scope/fallback) ----
    const [deletingTask, setDeletingTask] = useState<PeriodicTask | null>(null);

    const handleConfirmDelete = () => {
        if (!deletingTask) return;
        // C-TASK-11: double-click OK -> DELETE lần 2 trả 404 -> toast "Xoá thất bại" dù đã xoá.
        if (!submitGuard.tryStart(`delete:${deletingTask.id}`)) return;
        const deletingId = deletingTask.id;
        deleteMutation.mutate(deletingTask.id, {
            onSettled: () => submitGuard.finish(`delete:${deletingId}`),
            onSuccess: () => {
                message.success(`Đã xoá "${deletingTask.title}"`);
                setDeletingTask(null);
            },
            onError: (err: any) => {
                message.error(err?.response?.data?.message || 'Xoá thất bại');
                setDeletingTask(null);
            },
        });
    };

    // ---- Modal Khoá / Mở khoá (Phase 5, PLAN mục 2.9) ----
    // Khoá cần Modal riêng vì có `lockNote` (optional, TextArea) - Mở khoá
    // KHÔNG cần input gì nên dùng Popconfirm inline ngay trong cột Thao tác,
    // không cần state riêng (mirror cách gỡ liên kết/Phụ trách phụ ở
    // `TaskLinksModal.tsx` dùng Popconfirm cho hành động không cần nhập gì).
    const lockMutation = useLockPeriodicTask();
    const unlockMutation = useUnlockPeriodicTask();
    const [lockingTask, setLockingTask] = useState<PeriodicTask | null>(null);
    const [lockNoteInput, setLockNoteInput] = useState('');

    const handleConfirmLock = () => {
        if (!lockingTask) return;
        // C-TASK-11: double-click OK -> 2 lần khoá = 2 dòng lịch sử "Khoá" + 2 thông báo cho người phụ trách.
        if (!submitGuard.tryStart(`lock:${lockingTask.id}`)) return;
        const lockingId = lockingTask.id;
        lockMutation.mutate(
            { id: lockingTask.id, lockNote: lockNoteInput.trim() || undefined },
            {
                onSettled: () => submitGuard.finish(`lock:${lockingId}`),
                onSuccess: () => {
                    message.success(`Đã khoá "${lockingTask.title}"`);
                    setLockingTask(null);
                    setLockNoteInput('');
                },
                onError: (err) => message.error(getApiErrorMessage(err, 'Khoá thất bại')),
            },
        );
    };

    const handleUnlock = (task: PeriodicTask) => {
        unlockMutation.mutate(task.id, {
            onSuccess: () => message.success(`Đã mở khoá "${task.title}"`),
            onError: (err) => message.error(getApiErrorMessage(err, 'Mở khoá thất bại')),
        });
    };

    const columns = [
        {
            title: 'Công việc',
            dataIndex: 'title',
            key: 'title',
            width: 260,
            // Phase 8 (yêu cầu chủ dự án 2026-09-15, đã qua 2 vòng phản hồi
            // - xem JSDoc `TaskChainGroupedList` để biết đầy đủ lý do): CÂY
            // PHÂN CẤP staircase THẬT, cùng công thức toạ độ với Agenda
            // (`ownTrunkX/parentTrunkX = depth * STEP + TRUNK_OFFSET`) - chỉ
            // khác ở STEP nhỏ hơn (cột "Công việc" chỉ rộng 260px, cần STEP
            // hẹp hơn Agenda để không đẩy chữ tràn ra ngoài khi chuỗi có
            // nhiều cấp). Bảng có `<tr>` RIÊNG cho từng Task (không có 1
            // khối DOM chung để trục tự co giãn theo `flow-root` như Agenda),
            // nên vẫn giữ cách "bleed" bằng số px cố định (giả định padding
            // mặc định AntD Table, xem ghi chú `CONTENT_H` - đã từng lưu ý
            // cần chủ dự án xác nhận trực quan nếu đổi `size`/theme Table).
            render: (title: string, record: PeriodicTask) => {
                const chain = chains.get(record.id);
                const runFlag = chainRunFlags.get(record.id);
                const CONTENT_H = 24;
                const BEND_Y = CONTENT_H / 2; // điểm bẻ góc, giữa chiều cao nội dung 1 dòng
                const STEP = 24; // khoảng cách giữa 2 trục liền kề = chiều dài nhánh ngang
                const TRUNK_OFFSET = 9;
                const TRUNK_TO_TEXT = 15;
                const depth = runFlag?.depth ?? 0;
                const ownTrunkX = depth * STEP + TRUNK_OFFSET;
                const parentTrunkX = (depth - 1) * STEP + TRUNK_OFFSET;
                const trunkXAt = (d: number) => d * STEP + TRUNK_OFFSET;
                return (
                    <div style={{ position: 'relative', paddingLeft: runFlag ? ownTrunkX + TRUNK_TO_TEXT : 0 }}>
                        {runFlag && (
                            <>
                                {/* Gạch dọc XUYÊN SUỐT cả chiều cao dòng, tại trục của các
                                    TỔ TIÊN (không phải cha trực tiếp) CHƯA xong nhánh - giữ
                                    đường nối của tổ tiên liền mạch khi có nhánh anh em khác
                                    (con khác của cùng 1 cha) chen ở giữa. 2026-09-15 fix: đây
                                    là phần CÒN THIẾU khiến 2 Task cùng cấp (cùng 1 cha) bị vẽ
                                    lồng vào nhau thay vì cùng 1 trục cha. */}
                                {runFlag.passThroughDepths.map((d) => (
                                    <div
                                        key={`pass-${d}`}
                                        aria-hidden
                                        style={{
                                            position: 'absolute',
                                            left: trunkXAt(d),
                                            top: 0,
                                            height: CONTENT_H,
                                            width: 2,
                                            backgroundColor: runFlag.color,
                                            borderRadius: 1,
                                        }}
                                    />
                                ))}
                                {/* Đoạn dọc đi vào TỪ trục Task CHA (cấp nông hơn 1 bậc) -
                                    chỉ dòng KHÔNG phải gốc mới có (gốc không có cha). Bleed
                                    lên trên mép `<td>` (top âm) để nối liền với đoạn "đi tiếp
                                    xuống" của dòng phía trên (cha, hoặc gạch xuyên suốt của
                                    tổ tiên nếu dòng ngay trên là 1 nhánh anh em khác). */}
                                {!runFlag.isRoot && (
                                    <div
                                        aria-hidden
                                        style={{
                                            position: 'absolute',
                                            left: parentTrunkX,
                                            top: -20,
                                            height: 20 + BEND_Y,
                                            width: 2,
                                            backgroundColor: runFlag.color,
                                            borderRadius: 1,
                                        }}
                                    />
                                )}
                                {/* Nhánh ngang bẻ góc 90° - nối từ trục CHA sang sát điểm
                                    bắt đầu nội dung dòng này (dài đúng `STEP`, LUÔN đủ dài dù
                                    đang ở cấp nào). Gốc không có nhánh (không có cha). */}
                                {!runFlag.isRoot && (
                                    <div
                                        aria-hidden
                                        style={{
                                            position: 'absolute',
                                            left: parentTrunkX,
                                            top: BEND_Y - 1,
                                            width: ownTrunkX + TRUNK_TO_TEXT - 4 - parentTrunkX,
                                            height: 2,
                                            backgroundColor: runFlag.color,
                                            borderRadius: 1,
                                        }}
                                    />
                                )}
                                {/* Đoạn dọc TẠI TRỤC CHA, kéo dài từ điểm bẻ góc xuống hết
                                    dòng - CHỈ khi dòng này CHƯA phải con cuối của cha (còn
                                    Task anh em khác - vd 2 Task "Ngày" cùng cha "Tuần" - sẽ
                                    xuất hiện ở (các) dòng ngay bên dưới, đọc bằng
                                    `passThroughDepths` của chính chúng). Đây chính là phần
                                    khiến 2 con CÙNG cấp nối vào ĐÚNG 1 trục cha thay vì trục
                                    của nhau. */}
                                {!runFlag.isRoot && !runFlag.isLastChild && (
                                    <div
                                        aria-hidden
                                        style={{
                                            position: 'absolute',
                                            left: parentTrunkX,
                                            top: BEND_Y,
                                            height: CONTENT_H - BEND_Y,
                                            width: 2,
                                            backgroundColor: runFlag.color,
                                            borderRadius: 1,
                                        }}
                                    />
                                )}
                                {/* Đoạn dọc đi tiếp xuống dòng CON kế tiếp, tại trục của
                                    CHÍNH dòng này - chỉ khi dòng này CÓ con đang hiển thị
                                    ngay sau. */}
                                {runFlag.hasVisibleChildren && (
                                    <div
                                        aria-hidden
                                        style={{
                                            position: 'absolute',
                                            left: ownTrunkX,
                                            top: BEND_Y,
                                            height: 20 + BEND_Y,
                                            width: 2,
                                            backgroundColor: runFlag.color,
                                            borderRadius: 1,
                                        }}
                                    />
                                )}
                                {/* Chấm đánh dấu node - vẽ cho MỌI dòng trong chuỗi kể cả
                                    gốc, tại đúng trục của cấp đó. */}
                                <span
                                    aria-hidden
                                    style={{
                                        position: 'absolute',
                                        left: ownTrunkX - 4,
                                        top: BEND_Y - 5,
                                        width: 10,
                                        height: 10,
                                        borderRadius: '50%',
                                        backgroundColor: runFlag.color,
                                        border: '2px solid var(--ant-color-bg-container, #fff)',
                                        boxSizing: 'content-box',
                                    }}
                                />
                            </>
                        )}
                        <div style={{ minHeight: CONTENT_H, display: 'flex', alignItems: 'center' }}>
                            <Space align="start" wrap size={4}>
                                <TaskTitlePill title={title} color={record.color} maxLength={40} />
                                {chain && <TaskChainBadge chain={chain} currentTaskId={record.id} resolveTask={resolveChainTask} />}
                            </Space>
                        </div>
                        {/* BUG THẬT (2026-09-16, chủ dự án báo, xem JSDoc đầy đủ ở
                            `TaskMiniCard.tsx`): trước đây CHỈ hiện `record.note`, thiếu
                            hẳn `record.description`, text dài liền không khoảng trắng
                            tràn khỏi ô do AntD `Text ellipsis` tự dùng `inline-block`
                            (shrink-to-fit), VÀ Tooltip nổi lệch khỏi vị trí hover do
                            `display:'block'` cũ chiếm hết bề rộng div cha (Tooltip canh
                            giữa theo khung ĐÓ, không theo chữ thật) - đổi `display:
                            'inline-block'` để span co đúng theo chữ hiển thị. Dùng NHÃN
                            CHỮ "Mô tả:"/"Ghi chú:" (không Emoji - phản hồi chủ dự án:
                            Emoji khó hiểu, hiện lệch font tuỳ hệ điều hành). Mirror ĐÚNG
                            cách làm ở `TaskMiniCard.tsx` (Kanban/Agenda) để 2 nơi đồng
                            nhất - kể cả phần nhãn đậm/to hơn nội dung (MỚI 2026-09-16,
                            yêu cầu chủ dự án qua ảnh chụp "Xem theo Ngày"). */}
                        {record.description && (
                            <div style={{ minWidth: 0 }}>
                                <Tooltip
                                    title={
                                        <div style={{ maxWidth: 280, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                                            <span style={{ fontWeight: 600, fontSize: 13 }}>Mô tả:</span> <LinkifiedText text={record.description} linkColor="#69b1ff" />
                                        </div>
                                    }
                                >
                                    <Text type="secondary" style={{ fontSize: 12, display: 'inline-block', maxWidth: '100%', verticalAlign: 'top' }}>
                                        <span style={{ fontWeight: 600, fontSize: 13, color: themeText('rgba(0,0,0,0.75)') }}>Mô tả:</span>{' '}
                                        <LinkifiedText text={record.description} maxLength={60} />
                                    </Text>
                                </Tooltip>
                            </div>
                        )}
                        {record.note && (
                            <div style={{ minWidth: 0 }}>
                                <Tooltip
                                    title={
                                        <div style={{ maxWidth: 280, whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}>
                                            <span style={{ fontWeight: 600, fontSize: 13 }}>Ghi chú:</span> <LinkifiedText text={record.note} linkColor="#69b1ff" />
                                        </div>
                                    }
                                >
                                    <Text type="secondary" italic style={{ fontSize: 12, display: 'inline-block', maxWidth: '100%', verticalAlign: 'top' }}>
                                        <span style={{ fontWeight: 600, fontSize: 13, color: themeText('rgba(0,0,0,0.75)'), fontStyle: 'normal' }}>
                                            Ghi chú:
                                        </span>{' '}
                                        <LinkifiedText text={record.note} maxLength={60} />
                                    </Text>
                                </Tooltip>
                            </div>
                        )}
                    </div>
                );
            },
        },
        {
            title: 'Kỳ hạn',
            key: 'period',
            width: 190,
            render: (_: any, record: PeriodicTask) => (
                <Space orientation="vertical" size={0}>
                    <PeriodTypeTag type={record.periodType} />
                    <Text style={{ fontSize: 12 }}>
                        {dayjs(record.periodStartDate).format('DD/MM/YYYY')}
                        {record.periodStartDate !== record.periodEndDate &&
                            ` → ${dayjs(record.periodEndDate).format('DD/MM/YYYY')}`}
                    </Text>
                </Space>
            ),
        },
        {
            title: 'Trạng thái',
            key: 'status',
            width: 170,
            render: (_: any, record: PeriodicTask) => (
                <Space orientation="vertical" size={4}>
                    <Tag color={record.status?.color ?? DEFAULT_ENTITY_COLOR}>{record.status?.name ?? '—'}</Tag>
                    {isOverdueFlagged(record) && (
                        <Tooltip
                            title={
                                <>
                                    <div>Hạn kỳ: {dayjs(record.periodEndDate).format('DD/MM/YYYY')}{record.periodEndTime ? ` ${record.periodEndTime.slice(0, 5)}` : ''}</div>
                                    <div>Đã quá hạn {getOverdueDays(record)} ngày, chưa hoàn thành</div>
                                    {isManualOverdueActive(record) && (
                                        <div>
                                            Đã có dấu quá hạn
                                            {record.overdueMarkedAt && ` lúc ${dayjs(record.overdueMarkedAt).format('HH:mm DD/MM/YYYY')}`}
                                        </div>
                                    )}
                                </>
                            }
                        >
                            <Tag color="error" icon={<FlagFilled />}>
                                Quá hạn {getOverdueDays(record)} ngày
                            </Tag>
                        </Tooltip>
                    )}
                    {record.isLocked && (
                        <Tooltip
                            title={
                                <>
                                    <div>
                                        Khoá bởi: {(record.lockedById && userNameById.get(record.lockedById)) ?? '—'}
                                    </div>
                                    {record.lockedAt && <div>Lúc: {dayjs(record.lockedAt).format('HH:mm DD/MM/YYYY')}</div>}
                                    {record.lockNote && <div>Ghi chú: {record.lockNote}</div>}
                                </>
                            }
                        >
                            <Tag color="red" icon={<LockOutlined />}>
                                Đã khoá
                            </Tag>
                        </Tooltip>
                    )}
                </Space>
            ),
        },
        {
            title: 'Feedback',
            key: 'feedback',
            width: 240,
            render: (_: any, record: PeriodicTask) => <TaskFeedbackCell task={record} />,
        },
        {
            title: 'Phụ trách',
            key: 'primaryAssignee',
            width: 220,
            render: (_: any, record: PeriodicTask) => <TaskAssignees task={record} />,
        },
        {
            title: 'Phòng ban',
            key: 'department',
            width: 140,
            render: (_: any, record: PeriodicTask) =>
                record.department ? (
                    <Tag color={resolveEntityColor(record.department.color)}>{record.department.name}</Tag>
                ) : (
                    <Text type="secondary">—</Text>
                ),
        },
        {
            // Luôn hiển thị (khác Phase 1) - nút "Liên kết" chỉ cần
            // `periodic_tasks.view` (ai đứng được ở trang này cũng có sẵn,
            // xem guard redirect đầu file), KHÔNG phụ thuộc canEdit/canDelete
            // như Sửa/Xoá bên dưới.
            title: 'Thao tác',
            key: 'action',
            // Chế độ chỉ-icon: ~8 nút x 32px -> 300px là đủ (trước luôn 540px -> thừa nửa cột trống, cột cố định bên
            // phải còn đè lên cột Phụ trách). Có chữ thì giữ 540px như cũ.
            width: iconActions ? 300 : 540,
            fixed: 'right' as const,
            // Phase 8 (PLAN mục Phase 8): tách nhóm nút này ra `TaskActionsBar`
            // dùng chung cho cả 4 view (Table/Agenda/Kanban/Calendar) - xem
            // JSDoc file đó. Hành vi/RBAC giữ NGUYÊN 100% so với Phase 1-7.
            render: (_: any, record: PeriodicTask) => (
                <TaskActionsBar
                    task={record}
                    canEdit={canEdit}
                    canEditLocked={canEditLocked}
                    canApprove={canApprove}
                    canDelete={canDelete}
                    onLink={setLinkingTask}
                    onChecklist={setChecklistingTask}
                    onCustomers={canViewCustomers ? setCustomersTask : undefined}
                    onAudit={setAuditingTask}
                    onEdit={openEditModal}
                    onLock={setLockingTask}
                    onUnlock={handleUnlock}
                    onDelete={setDeletingTask}
                    unlockLoading={unlockMutation.isPending && unlockMutation.variables === record.id}
                    iconOnly={iconActions}
                    wrap={iconActions}
                />
            ),
        },
    ];

    const filterColStyle: React.CSSProperties | undefined = isMobile && !filtersOpen ? { display: 'none' } : undefined;
    // Mobile: số lọc ĐANG BẬT trong bảng "Lọc" (Của tôi / Quá hạn / Khoảng thời gian luôn hiện riêng nên không đếm).
    const mobileFilterPanelCount = [periodType, statusId, primaryAssigneeId, secondaryAssigneeId, departmentId].filter(
        (v) => v !== undefined && v !== null,
    ).length;
    const clearPanelFilters = () => {
        setPeriodType(undefined);
        setStatusId(undefined);
        setPrimaryAssigneeId(undefined);
        setSecondaryAssigneeId(undefined);
        setDepartmentId(undefined);
    };
    // "Của tôi (chính + phụ)": bật thì bỏ lọc Phụ trách chính/phụ (2 chế độ loại trừ nhau).
    const toggleMine = () => {
        if (!user) return;
        if (assigneeId === user.id) {
            setAssigneeId(undefined);
        } else {
            setAssigneeId(user.id);
            setPrimaryAssigneeId(undefined);
            setSecondaryAssigneeId(undefined);
        }
    };
    // Mobile: chuyển chế độ xem dạng icon TRÊN, chữ DƯỚI (trước: icon + chữ 1 hàng bị cắt thành "...").
    const viewLabel = (text: string, icon: React.ReactNode, mobileText = text) =>
        isMobile ? (
            <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', lineHeight: 1.2, padding: '4px 0' }}>
                <span style={{ fontSize: 16 }}>{icon}</span>
                <span style={{ fontSize: 11 }}>{mobileText}</span>
            </div>
        ) : (
            text
        );

    return (
        <TaskFeedbackProvider limit={feedbackLimit}>
        <div style={{ padding: isMobile ? 12 : 24 }}>
            <div
                style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: 16,
                    flexWrap: 'wrap',
                    gap: 12,
                }}
            >
                <div>
                    <Title level={4} style={{ margin: 0 }}>
                        Công việc định kỳ
                    </Title>
                    <Text type="secondary" style={isMobile ? { display: 'none' } : undefined}>
                        Công việc lặp lại theo Ngày/Tuần/Tháng/Năm, tạo thủ công từng kỳ (không có cơ chế tự sinh
                        lặp lại). Bạn chỉ thấy Task trong phạm vi quyền của mình (xem/sửa theo own/phòng ban/tất cả).
                    </Text>
                </div>
                <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', width: isMobile ? '100%' : undefined }}>
                    {canManageSupervisors && (
                        <Button style={isMobile ? { flex: 1 } : undefined} icon={<EyeOutlined />} onClick={() => setSupervisorsOpen(true)}>
                            {isMobile ? 'Giám sát' : 'Người giám sát'}
                        </Button>
                    )}
                    {/* Drawer render qua portal - đặt ở đây cho gần nút mở. */}
                    {canManageSupervisors && <TaskSupervisorsDrawer open={supervisorsOpen} onClose={() => setSupervisorsOpen(false)} />}
                    {canManageStatuses && (
                        <Button style={isMobile ? { flex: 1 } : undefined} icon={<SettingOutlined />} onClick={() => router.push('/quan-ly-trang-thai-cong-viec')}>
                            {isMobile ? 'Trạng thái' : 'Quản lý Trạng thái'}
                        </Button>
                    )}
                    {canCreate && (
                        <Button style={isMobile ? { flex: 1 } : undefined} type="primary" icon={<PlusOutlined />} onClick={openCreateModal}>
                            {isMobile ? 'Tạo công việc' : 'Tạo Công việc mới'}
                        </Button>
                    )}
                </div>
            </div>

            <Row gutter={[isMobile ? 8 : 12, isMobile ? 8 : 12]} style={{ marginBottom: isMobile ? 8 : 16 }}>
                <Col xs={24} sm={12} md={6}>
                    <div style={{ display: 'flex', gap: 8 }}>
                        <Input
                            allowClear
                            placeholder="Tìm theo tiêu đề..."
                            prefix={<SearchOutlined />}
                            value={searchInput}
                            onChange={(e) => setSearchInput(e.target.value)}
                        />
                        {isMobile && (
                            <Badge count={mobileFilterPanelCount} size="small" offset={[-4, 4]}>
                                <Button
                                    icon={<FilterOutlined />}
                                    type={filtersOpen ? 'primary' : 'default'}
                                    aria-label="Bộ lọc"
                                    aria-expanded={filtersOpen}
                                    onClick={() => setFiltersOpen((v) => !v)}
                                >
                                    Lọc
                                </Button>
                            </Badge>
                        )}
                    </div>
                </Col>
                {/* Mobile: 3 lọc dùng nhiều nhất luôn hiện (không phải mở Bộ lọc): Của tôi / Quá hạn / Khoảng thời gian. */}
                {isMobile && (
                    <Col span={24}>
                        <div style={{ display: 'flex', gap: 6 }}>
                            <Button
                                type={user && assigneeId === user.id ? 'primary' : 'default'}
                                icon={<UserOutlined />}
                                aria-pressed={!!user && assigneeId === user.id}
                                onClick={toggleMine}
                            >
                                Của tôi
                            </Button>
                            <Button
                                danger
                                type={overdueOnly ? 'primary' : 'default'}
                                icon={<FlagFilled />}
                                aria-pressed={overdueOnly}
                                onClick={() => setOverdueOnly((v) => !v)}
                            >
                                Quá hạn
                            </Button>
                            <Select
                                style={{ flex: 1, minWidth: 0 }}
                                aria-label="Khoảng thời gian"
                                value={activeQuickRange ?? 'custom'}
                                onChange={(k: QuickRangeKey | 'custom') => k !== 'custom' && setDateRange(getQuickRange(k))}
                                popupMatchSelectWidth={false}
                                options={[
                                    ...QUICK_RANGES.map(({ key, label }) => ({ value: key, label })),
                                    {
                                        value: 'custom',
                                        disabled: true,
                                        label: `${dateRange[0].format('DD/MM')} – ${dateRange[1].format('DD/MM')}`,
                                    },
                                ]}
                            />
                        </div>
                    </Col>
                )}
                <Col xs={12} sm={6} md={4} style={filterColStyle}>
                    <Select
                        allowClear
                        placeholder="Loại kỳ"
                        style={{ width: '100%' }}
                        value={periodType}
                        onChange={(v) => setPeriodType(v)}
                        options={(Object.keys(PERIOD_TYPE_LABELS) as PeriodType[]).map((pt) => ({
                            value: pt,
                            label: <PeriodTypeTag type={pt} style={{ marginInlineEnd: 0 }} />,
                        }))}
                    />
                </Col>
                <Col xs={12} sm={6} md={4} style={filterColStyle}>
                    <Select
                        allowClear
                        placeholder="Trạng thái"
                        style={{ width: '100%' }}
                        value={statusId}
                        onChange={(v) => setStatusId(v)}
                        options={statuses.map((s) => ({
                            value: s.id,
                            label: <Tag color={s.color} style={{ marginInlineEnd: 0 }}>{s.name}</Tag>,
                        }))}
                    />
                </Col>
                <Col xs={12} sm={6} md={4} style={isMobile ? { display: 'none' } : undefined}>
                    <Tooltip title="Công việc mình phụ trách (chính hoặc phụ). Chọn Phụ trách chính/phụ ở bên cạnh sẽ tắt chế độ này.">
                        <Button
                            block
                            type={user && assigneeId === user.id ? 'primary' : 'default'}
                            onClick={toggleMine}
                        >
                            Của tôi (chính + phụ)
                        </Button>
                    </Tooltip>
                </Col>
                <Col xs={12} sm={6} md={4} style={filterColStyle}>
                    <Select
                        allowClear
                        showSearch={{ optionFilterProp: 'label' }}
                        placeholder="Phụ trách chính"
                        style={{ width: '100%' }}
                        value={primaryAssigneeId}
                        onChange={(v) => {
                            setPrimaryAssigneeId(v ?? undefined);
                            setAssigneeId(undefined);
                        }}
                        optionLabelProp="label"
                        optionRender={renderUserOption}
                        popupMatchSelectWidth={false}
                        options={filterUsersView.map((u: any) => ({ value: u.id, label: u.name, user: u }))}
                    />
                </Col>
                <Col xs={12} sm={6} md={4} style={filterColStyle}>
                    <Select
                        allowClear
                        showSearch={{ optionFilterProp: 'label' }}
                        placeholder="Phụ trách phụ"
                        style={{ width: '100%' }}
                        value={secondaryAssigneeId}
                        onChange={(v) => {
                            setSecondaryAssigneeId(v ?? undefined);
                            setAssigneeId(undefined);
                        }}
                        optionLabelProp="label"
                        optionRender={renderUserOption}
                        popupMatchSelectWidth={false}
                        options={filterUsersView.map((u: any) => ({ value: u.id, label: u.name, user: u }))}
                    />
                </Col>
                <Col xs={12} sm={6} md={4} style={filterColStyle}>
                    <Select
                        allowClear
                        placeholder="Phòng ban"
                        style={{ width: '100%' }}
                        value={departmentId}
                        onChange={(v) => setDepartmentId(v)}
                        options={filterDepartmentsView.map((d) => ({
                            value: d.id,
                            label: <Tag color={resolveEntityColor(d.color)} style={{ marginInlineEnd: 0 }}>{d.name}</Tag>,
                        }))}
                    />
                </Col>
                <Col xs={12} sm={6} md={4} style={isMobile ? { display: 'none' } : undefined}>
                    <Tooltip title="Chỉ hiện Công việc chưa hoàn thành đã quá hạn kỳ từ 3 ngày trở lên (hoặc đã có dấu quá hạn). Áp dụng cho mọi chế độ xem.">
                        <Button
                            block
                            danger
                            type={overdueOnly ? 'primary' : 'default'}
                            icon={<FlagFilled />}
                            aria-pressed={overdueOnly}
                            onClick={() => setOverdueOnly((v) => !v)}
                        >
                            Chỉ Task quá hạn
                        </Button>
                    </Tooltip>
                </Col>
                <Col xs={24} sm={12} md={6} style={filterColStyle}>
                    <RangePicker
                        style={{ width: '100%' }}
                        format="DD/MM/YYYY"
                        placeholder={['Từ ngày', 'Đến ngày']}
                        value={dateRange}
                        allowClear={false}
                        onChange={(vals) => setDateRange(vals as [Dayjs | null, Dayjs | null] | null)}
                    />
                </Col>
                {isMobile && filtersOpen && (
                    <Col span={24}>
                        <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                            <Text type="secondary" style={{ fontSize: 12 }}>
                                {mobileFilterPanelCount ? `Đang lọc ${mobileFilterPanelCount} mục` : 'Chưa lọc thêm mục nào'}
                            </Text>
                            <Space size={6}>
                                <Button size="small" disabled={!mobileFilterPanelCount} onClick={clearPanelFilters}>
                                    Xoá lọc
                                </Button>
                                <Button size="small" type="primary" onClick={() => setFiltersOpen(false)}>
                                    Xong
                                </Button>
                            </Space>
                        </div>
                    </Col>
                )}
                {/* Mobile dùng ô chọn Khoảng thời gian ở hàng lọc nhanh phía trên (trước: dải nút cuộn ngang bị cắt). */}
                <Col span={24} style={isMobile ? { display: 'none' } : undefined}>
                    <Space size={8} wrap>
                        <span style={{ color: themeText('rgba(0,0,0,0.45)'), fontSize: 13, whiteSpace: 'nowrap' }}>Lọc nhanh:</span>
                        {QUICK_RANGES.map(({ key, label }) => (
                            <Button
                                key={key}
                                size="small"
                                type={activeQuickRange === key ? 'primary' : 'default'}
                                onClick={() => setDateRange(activeQuickRange === key ? getThisWeekRange() : getQuickRange(key))}
                            >
                                {label}
                            </Button>
                        ))}
                    </Space>
                </Col>
            </Row>

            {/* Phase 8 (PLAN mục Phase 8) - View switcher. 'agenda' mặc định
                (giải quyết đúng phản ánh "khó kiểm tra ngày giờ" ở bảng gốc),
                người dùng tự đổi sang 'table' nếu muốn giao diện quen thuộc. */}
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: isMobile ? 8 : 12, marginBottom: isMobile ? 12 : 16 }}>
            <div style={isMobile ? { width: '100%' } : undefined}>
            <Segmented
                block={isMobile}
                value={view}
                onChange={(v) => {
                    const next = v as typeof view;
                    setView(next);
                    // Lịch tháng hiển thị cả tháng -> tải đúng tháng hiện tại (bounded, <= 31 ngày).
                    // Nhớ khoảng ngày đang xem để KHI RỜI Lịch thì quay về đúng khoảng đó (trước đây ở lại cả
                    // tháng -> Ngày/Kanban/Bảng bị kéo theo dữ liệu cả tháng dù người dùng chỉ xem 1 tuần).
                    if (next === 'calendar' && view !== 'calendar') {
                        rangeBeforeCalendarRef.current = dateRange;
                        setDateRange(getMonthRange(dayjs()));
                    } else if (view === 'calendar' && next !== 'calendar' && rangeBeforeCalendarRef.current) {
                        setDateRangeRaw(rangeBeforeCalendarRef.current);
                        rangeBeforeCalendarRef.current = null;
                    }
                }}
                options={[
                    { label: viewLabel('Bảng', <TableOutlined />), value: 'table', icon: isMobile ? undefined : <TableOutlined /> },
                    { label: viewLabel('Xem theo Ngày', <UnorderedListOutlined />, 'Theo ngày'), value: 'agenda', icon: isMobile ? undefined : <UnorderedListOutlined /> },
                    { label: viewLabel('Kanban', <AppstoreOutlined />), value: 'kanban', icon: isMobile ? undefined : <AppstoreOutlined /> },
                    { label: viewLabel('Lịch tháng', <CalendarOutlined />, 'Lịch'), value: 'calendar', icon: isMobile ? undefined : <CalendarOutlined /> },
                    ...(canTrash
                        ? [{ label: viewLabel('Thùng rác', <DeleteOutlined />, 'Thùng rác'), value: 'trash', icon: isMobile ? undefined : <DeleteOutlined /> }]
                        : []),
                ]}
            />
            </div>
            {!isMobile && (view === 'table' || view === 'agenda' || view === 'kanban') && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <Switch size="small" checked={iconActions} onChange={setIconActions} />
                    <Text type="secondary" style={{ fontSize: 12 }}>Nút thao tác gọn (chỉ icon)</Text>
                </span>
            )}
            {!isMobile && view === 'agenda' && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <Switch size="small" checked={agendaDayColumn} onChange={setAgendaDayColumn} />
                    <Text type="secondary" style={{ fontSize: 12 }}>Hiện dạng cột Ngày</Text>
                </span>
            )}
            {(view === 'table' || view === 'agenda') && (
                <span style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}>
                    <Text type="secondary" style={{ fontSize: 12 }}>Feedback hiển thị</Text>
                    <Select
                        size="small"
                        value={feedbackLimit}
                        onChange={setFeedbackLimit}
                        style={{ width: 120 }}
                        options={FEEDBACK_LIMIT_OPTIONS.map((n) => ({ value: n, label: `${n} gần nhất` }))}
                        aria-label="Số feedback gần nhất hiển thị"
                    />
                </span>
            )}
            </div>

            {view === 'table' && isMobile && (
                <Spin spinning={isLoading || isFetching}>
                    {tableTasksSorted.length === 0 && !(isLoading || isFetching) ? (
                        <Empty description="Không có Công việc nào khớp bộ lọc" style={{ padding: 32 }} />
                    ) : (
                        <PeriodicTaskMobileList
                            tasks={tableTasksSorted}
                            chains={chains}
                            resolveChainTask={resolveChainTask}
                            onInlineSave={inlineSave}
                            statuses={statuses}
                            focusedTaskId={focusPhase ? focusedTaskId : null}
                            canEdit={canEdit}
                            canEditLocked={canEditLocked}
                            canApprove={canApprove}
                            canDelete={canDelete}
                            onLink={setLinkingTask}
                            onChecklist={setChecklistingTask}
                            onCustomers={canViewCustomers ? setCustomersTask : undefined}
                            onAudit={setAuditingTask}
                            onEdit={openEditModal}
                            onLock={setLockingTask}
                            onUnlock={handleUnlock}
                            onDelete={setDeletingTask}
                            isUnlocking={(id) => unlockMutation.isPending && unlockMutation.variables === id}
                        />
                    )}
                    <div style={{ display: 'flex', justifyContent: 'center', marginTop: 12 }}>
                        <Pagination
                            simple
                            current={page}
                            pageSize={limit}
                            total={data?.total ?? 0}
                            showSizeChanger={false}
                            onChange={(p) => {
                                setPage(p);
                                window.scrollTo({ top: 0, behavior: 'smooth' });
                            }}
                        />
                    </div>
                    <div style={{ textAlign: 'center', marginTop: 4 }}>
                        <Text type="secondary" style={{ fontSize: 12 }}>Tổng cộng {data?.total ?? 0} Công việc</Text>
                    </div>
                </Spin>
            )}

            {view === 'table' && !isMobile && (
                <Table
                    rowKey="id"
                    loading={isLoading || isFetching}
                    columns={columns}
                    dataSource={tableTasksSorted}
                    scroll={{ x: 'max-content' }}
                    // Highlight "mục tiêu" khi tới từ thông báo (PLAN 7.5) - mirror
                    // đúng bảng Khách hàng: nhấp nháy 3 lần rồi giữ viền cam.
                    rowClassName={(record) =>
                        focusedTaskId === record.id
                            ? focusPhase === 'flash'
                                ? 'notif-focus-flash'
                                : focusPhase === 'marked'
                                    ? 'notif-focus-marked'
                                    : ''
                            : ''
                    }
                    pagination={{
                        current: page,
                        pageSize: limit,
                        total: data?.total ?? 0,
                        showSizeChanger: true,
                        showTotal: (total) => `Tổng cộng ${total} Công việc`,
                        onChange: (p, ps) => {
                            setPage(p);
                            setLimit(ps);
                        },
                    }}
                />
            )}

            {view === 'agenda' && (
                <PeriodicTasksAgendaView
                    iconActions={iconActions}
                    dayColumn={agendaDayColumn}
                    tasks={viewTasks}
                    loading={viewBusy}
                    chains={chains}
                    edges={linksData?.edges ?? []}
                    resolveChainTask={resolveChainTask}
                    onInlineSave={inlineSave}
                    statuses={statuses}
                    canEdit={canEdit}
                    canEditLocked={canEditLocked}
                    canApprove={canApprove}
                    canDelete={canDelete}
                    onLink={setLinkingTask}
                    onChecklist={setChecklistingTask}
                    onCustomers={canViewCustomers ? setCustomersTask : undefined}
                    onAudit={setAuditingTask}
                    onEdit={openEditModal}
                    onLock={setLockingTask}
                    onUnlock={handleUnlock}
                    onDelete={setDeletingTask}
                    isUnlocking={(id) => unlockMutation.isPending && unlockMutation.variables === id}
                />
            )}

            {view === 'kanban' && (
                <PeriodicTasksKanbanView
                    iconActions={iconActions}
                    tasks={viewTasks}
                    statuses={statuses}
                    loading={viewBusy}
                    chains={chains}
                    resolveChainTask={resolveChainTask}
                    canEdit={canEdit}
                    canEditLocked={canEditLocked}
                    canApprove={canApprove}
                    canDelete={canDelete}
                    onLink={setLinkingTask}
                    onChecklist={setChecklistingTask}
                    onCustomers={canViewCustomers ? setCustomersTask : undefined}
                    onAudit={setAuditingTask}
                    onEdit={openEditModal}
                    onLock={setLockingTask}
                    onUnlock={handleUnlock}
                    onDelete={setDeletingTask}
                    isUnlocking={(id) => unlockMutation.isPending && unlockMutation.variables === id}
                />
            )}

            {view === 'trash' && canTrash && <TaskTrashTab />}

            {view === 'calendar' && (
                <PeriodicTasksCalendarView
                    onPanelChange={(d) => setDateRange(getMonthRange(d))}
                    tasks={viewTasks}
                    onSelectTask={canEdit ? openEditModal : undefined}
                    chains={chains}
                    resolveChainTask={resolveChainTask}
                />
            )}

            {/* 3 view tải dần - đặt DƯỚI view: Ngày/Kanban tự tải trang kế khi thanh này cuộn vào màn hình; Lịch tháng chỉ tải khi bấm. */}
            {view !== 'table' && view !== 'trash' && (
                <LoadMoreBar
                    loaded={viewTasks.length}
                    total={viewTotal}
                    hasMore={!!viewHasMore}
                    loadingMore={viewFetchingMore}
                    onLoadMore={loadMoreView}
                    auto={view !== 'calendar'}
                />
            )}

            {/* Modal Thêm/Sửa */}
            <Modal
                title={editingTask ? `Sửa "${editingTask.title}"` : 'Tạo Công việc định kỳ mới'}
                open={modalOpen}
                onCancel={() => setModalOpen(false)}
                onOk={handleSubmit}
                confirmLoading={createMutation.isPending || updateMutation.isPending}
                width={640}
            >
                <Form form={form} layout="vertical">
                    <Form.Item
                        name="title"
                        label="Tiêu đề"
                        rules={[
                            { required: true, message: 'Vui lòng nhập tiêu đề' },
                            { max: 255, message: 'Tiêu đề tối đa 255 ký tự' },
                        ]}
                    >
                        <Input placeholder="Ví dụ: Gọi lại 5 khách tiềm năng" />
                    </Form.Item>
                    <Form.Item name="description" label="Mô tả" rules={[{ max: 1000, message: 'Mô tả quá dài' }]}>
                        <Input.TextArea rows={2} placeholder="Không bắt buộc" />
                    </Form.Item>
                    <Row gutter={12}>
                        <Col xs={24} md={10}>
                            <Form.Item
                                name="periodType"
                                label="Loại kỳ"
                                rules={[{ required: true, message: 'Chọn loại kỳ' }]}
                            >
                                <Select
                                    options={(Object.keys(PERIOD_TYPE_LABELS) as PeriodType[]).map((pt) => ({
                                        value: pt,
                                        label: <PeriodTypeTag type={pt} style={{ marginInlineEnd: 0 }} />,
                                    }))}
                                />
                            </Form.Item>
                        </Col>
                        <Col xs={24} md={14}>
                            <Form.Item
                                name="periodRange"
                                label="Khoảng thời gian của kỳ"
                                rules={[{ required: true, message: 'Chọn ngày bắt đầu/kết thúc kỳ' }]}
                                tooltip="Biên tuần/tháng/năm KHÔNG tự suy ra - bạn tự chọn đúng khoảng của kỳ này"
                            >
                                <RangePicker style={{ width: '100%' }} format="DD/MM/YYYY" />
                            </Form.Item>
                        </Col>
                    </Row>
                    <Row gutter={12}>
                        <Col xs={24} md={10}>
                            <Form.Item
                                name="periodEndTime"
                                label="Giờ Deadline"
                                tooltip="Giờ hết hạn trong ngày kết thúc kỳ. Bỏ trống = 23:59"
                            >
                                <TimePicker style={{ width: '100%' }} format="HH:mm" placeholder="23:59" needConfirm={false} />
                            </Form.Item>
                        </Col>
                        {editingTask && (
                            <Col span={24}>
                                <Form.Item label="Lịch sử chuyển trạng thái (giờ/phút)">
                                    <TaskStatusLogsList taskId={editingTask.id} />
                                </Form.Item>
                            </Col>
                        )}
                    </Row>
                    <Row gutter={12}>
                        <Col xs={24} md={12}>
                            <Form.Item
                                name="primaryAssigneeId"
                                label="Người phụ trách chính"
                                rules={[{ required: true, message: 'Chọn người phụ trách chính' }]}
                            >
                                <Select
                                    showSearch={{ optionFilterProp: 'label' }}
                                    placeholder="Chọn nhân viên"
                                    optionLabelProp="label"
                                    optionRender={renderUserOption}
                                    popupMatchSelectWidth={false}
                                    options={filterUsers(users as any[], editingTask ? 'periodic_tasks.edit' : 'periodic_tasks.create', [editingTask?.primaryAssigneeId]).map((u: any) => ({ value: u.id, label: u.name, user: u }))}
                                />
                            </Form.Item>
                        </Col>
                        <Col xs={24} md={12}>
                            <Form.Item
                                name="departmentId"
                                label="Phòng ban"
                                tooltip="Bỏ trống sẽ tự lấy theo phòng ban của người phụ trách chính lúc tạo - sửa tự do sau đó"
                            >
                                <Select
                                    allowClear
                                    placeholder="Tự động theo người phụ trách"
                                    options={filterDepartments(departments, editingTask ? 'periodic_tasks.edit' : 'periodic_tasks.create').map((d) => ({
                                        value: d.id,
                                        label: (
                                            <Tag color={resolveEntityColor(d.color)} style={{ marginInlineEnd: 0 }}>
                                                {d.name}
                                            </Tag>
                                        ),
                                    }))}
                                />
                            </Form.Item>
                        </Col>
                    </Row>
                    <Row gutter={12}>
                        <Col xs={24} md={12}>
                            <Form.Item name="statusId" label="Trạng thái" tooltip="Bỏ trống dùng mặc định 'Chưa hoàn thành'">
                                <Select
                                    allowClear
                                    placeholder="Chưa hoàn thành (mặc định)"
                                    options={statuses.map((s) => ({
                                        value: s.id,
                                        label: <Tag color={s.color} style={{ marginInlineEnd: 0 }}>{s.name}</Tag>,
                                    }))}
                                />
                            </Form.Item>
                        </Col>
                        <Col xs={24} md={12}>
                            <Form.Item
                                name="color"
                                label="Màu Task"
                                tooltip="Chỉ dùng hiển thị UI (Card/Kanban/Calendar...) - không ảnh hưởng nghiệp vụ"
                                getValueFromEvent={(color) =>
                                    typeof color === 'string' ? color : color?.toHexString?.() ?? color
                                }
                            >
                                {/*
                                  ⚠️ FIX BUG THẬT (báo lỗi trực tiếp kèm ảnh chụp màn hình: tạo/sửa
                                  Task, kéo % (opacity) trên ColorPicker khiến field hiện
                                  "#188FFF,59%" và submit báo lỗi "color phải đúng định dạng hex 6
                                  ký tự") - component này KHÔNG có `disabledAlpha` như
                                  `ColorPickerField` (dùng chung cho Phòng ban/Vị trí/Role/Quản lý
                                  phụ trách - xem JSDoc component đó), nên AntD cho chọn opacity;
                                  khi alpha < 100%, `color.toHexString()` trả về hex 8 ký tự
                                  (`#RRGGBBAA`) thay vì 6 ký tự - KHÔNG khớp regex BE
                                  `^#[0-9A-Fa-f]{6}$` (`create-periodic-task.dto.ts`). Thêm
                                  `disabledAlpha` để đồng bộ đúng pattern ĐÃ CHẠY ĐÚNG ở
                                  `ColorPickerField` - Task cũng chỉ dùng màu này để hiển thị Tag/
                                  Card, không cần opacity.
                                */}
                                <ColorPicker showText format="hex" disabledAlpha />
                            </Form.Item>
                        </Col>
                    </Row>
                    <Form.Item name="note" label="Ghi chú" rules={[{ max: 1000, message: 'Ghi chú quá dài' }]}>
                        <Input.TextArea rows={2} placeholder="Không bắt buộc" />
                    </Form.Item>
                    {/* Link sản phẩm (không bắt buộc): chỉ http/https (khớp validate BE); để trống/xoá = không có link, cột "Link sản phẩm" ở Xem theo Ngày sẽ trống. */}
                    <Form.Item
                        name="productLink"
                        label="Link sản phẩm"
                        normalize={(v?: string) => v?.trim()}
                        rules={[
                            { max: 1000, message: 'Link tối đa 1000 ký tự' },
                            { pattern: /^https?:\/\/\S+$/i, message: 'Link phải bắt đầu bằng http:// hoặc https:// và không chứa khoảng trắng' },
                        ]}
                    >
                        <Input allowClear placeholder="https://… (nếu có)" />
                    </Form.Item>

                    {/* Gắn Khách hàng - hiện ở CẢ Tạo mới lẫn Sửa (yêu cầu chủ dự
                        án 2026-09-15), gate bằng `periodic_tasks.link_customer`
                        (PLAN mục 2.4). Ở chế độ Sửa: nếu Task đã có sẵn Customer
                        nhưng người xem KHÔNG có `customers.view` (quyền KHÁC),
                        `editingLinkedCustomers` sẽ là `undefined` dù đã tải xong
                        - ẩn hẳn phần này, hiện dòng cảnh báo thay vì list rỗng
                        gây hiểu nhầm "task chưa gắn khách hàng nào".
                        UI dạng list + ô tìm riêng (KHÔNG còn 1 Select multiple
                        gộp chung) - copy đúng UX 2 bước "chọn -> Gán" của
                        `TaskLinksModal.tsx` theo yêu cầu chủ dự án 2026-09-15,
                        vì Select multiple cũ hiện thẳng cả chip đã chọn lẫn
                        dropdown tìm trong CÙNG 1 ô rất khó dùng khi đã gắn
                        nhiều Khách hàng. */}
                    {canLinkCustomer && (!editingTask || editingTaskDetailLoading || editingLinkedCustomers) && (
                        <Form.Item
                            label="Khách hàng liên quan"
                            tooltip={editingTask ? undefined : 'Không bắt buộc - có thể gắn/gỡ sau qua nút "Liên kết"'}
                        >
                            <SimpleList
                                loading={!!editingTask && editingTaskDetailLoading}
                                size="small"
                                dataSource={customerIds.map((id) => knownCustomers[id]).filter((c): c is Customer => !!c)}
                                rowKey={(c) => c.id}
                                emptyText="Chưa gắn Khách hàng nào"
                                renderMeta={(c) => ({
                                    title: c.name,
                                    description: (
                                        <Space size={4}>
                                            <Text type="secondary" style={{ fontSize: 12 }}>
                                                {customerPhoneDisplay(c.phone)}
                                            </Text>
                                            {c.salesUser && <Tag color="blue">{c.salesUser.name}</Tag>}
                                        </Space>
                                    ),
                                })}
                                renderActions={(c) => [
                                    <Button
                                        key="remove-customer"
                                        size="small"
                                        danger
                                        type="text"
                                        icon={<DeleteOutlined />}
                                        onClick={() => setCustomerIds((prev) => prev.filter((id) => id !== c.id))}
                                    />,
                                ]}
                            />
                            <div style={{ marginTop: 12, display: 'flex', gap: 8 }}>
                                <Select
                                    mode="multiple"
                                    style={{ flex: 1 }}
                                    showSearch={{
                                        filterOption: false, // tắt filter mặc định, dùng onSearch (server-side)
                                        onSearch: setCustomerSearchInput,
                                    }}
                                    optionLabelProp="label"
                                    optionRender={renderCustomerOptionWithStatus}
                                    popupMatchSelectWidth={false}
                                    maxTagCount="responsive"
                                    placeholder="Tìm Khách hàng theo tên/SĐT để gắn (chọn nhiều được)"
                                    loading={customerSearchLoading}
                                    value={pendingCustomerIdsToAdd}
                                    onChange={setPendingCustomerIdsToAdd}
                                    options={customerSelectOptions.filter((o) => !customerIds.includes(o.value))}
                                    notFoundContent={customerSearchLoading ? 'Đang tìm...' : 'Không tìm thấy Khách hàng phù hợp'}
                                />
                                <CustomerQuickFilterButton value={customerQuickFilters} onChange={setCustomerQuickFilters} />
                                <Button
                                    type="primary"
                                    icon={<PlusOutlined />}
                                    disabled={pendingCustomerIdsToAdd.length === 0}
                                    onClick={() => {
                                        setCustomerIds((prev) => Array.from(new Set([...prev, ...pendingCustomerIdsToAdd])));
                                        setPendingCustomerIdsToAdd([]);
                                        setCustomerSearchInput('');
                                    }}
                                >
                                    Gán
                                </Button>
                            </div>
                        </Form.Item>
                    )}

                    {/* Phụ trách phụ - MỚI thêm vào modal Tạo/Sửa (yêu cầu chủ
                        dự án 2026-09-15, trước đây Phase 4 chỉ quản lý được
                        qua nút "Liên kết" sau khi Task đã tồn tại). Gate bằng
                        `periodic_tasks.edit` (KHÔNG có permission nhị phân
                        riêng như `link_customer`, mirror `TaskLinksModal.tsx`).
                        UI copy đúng list + ô tìm riêng từ `TaskLinksModal.tsx`. */}
                    {canEdit && (
                        <Form.Item label="Phụ trách phụ" tooltip="Người hỗ trợ thêm ngoài Phụ trách chính - không bắt buộc">
                            <SimpleList
                                loading={!!editingTask && editingTaskDetailLoading}
                                size="small"
                                dataSource={secondaryAssigneeIds
                                    .map((id) => users.find((u: any) => u.id === id))
                                    .filter((u): u is { id: number; name: string; email?: string } => !!u)}
                                rowKey={(u) => u.id}
                                emptyText="Chưa có Phụ trách phụ nào"
                                renderMeta={(u) => ({
                                    title: u.name,
                                    description: u.email ? (
                                        <Text type="secondary" style={{ fontSize: 12 }}>
                                            {u.email}
                                        </Text>
                                    ) : undefined,
                                })}
                                renderActions={(u) => [
                                    <Button
                                        key="remove-secondary"
                                        size="small"
                                        danger
                                        type="text"
                                        icon={<DeleteOutlined />}
                                        onClick={() => setSecondaryAssigneeIds((prev) => prev.filter((id) => id !== u.id))}
                                    />,
                                ]}
                            />
                            <div style={{ marginTop: 12, display: 'flex', gap: 8 }}>
                                <Select
                                    mode="multiple"
                                    style={{ flex: 1 }}
                                    showSearch={{ optionFilterProp: 'label' }}
                                    popupMatchSelectWidth={false}
                                    maxTagCount="responsive"
                                    placeholder="Chọn người để thêm làm Phụ trách phụ (chọn nhiều được)"
                                    value={pendingSecondaryUserIds}
                                    onChange={setPendingSecondaryUserIds}
                                    optionLabelProp="label"
                                    optionRender={renderUserOption}
                                    options={filterUsers(users as any[], editingTask ? 'periodic_tasks.edit' : 'periodic_tasks.create')
                                        .filter(
                                            (u: any) =>
                                                u.id !== watchedPrimaryAssigneeId && !secondaryAssigneeIds.includes(u.id),
                                        )
                                        .map((u: any) => ({
                                            value: u.id,
                                            label: u.email ? `${u.name} (${u.email})` : u.name,
                                            user: u,
                                        }))}
                                    notFoundContent="Không có người dùng nào đủ điều kiện"
                                />
                                <Button
                                    type="primary"
                                    icon={<PlusOutlined />}
                                    disabled={pendingSecondaryUserIds.length === 0}
                                    onClick={() => {
                                        setSecondaryAssigneeIds((prev) =>
                                            Array.from(new Set([...prev, ...pendingSecondaryUserIds])),
                                        );
                                        setPendingSecondaryUserIds([]);
                                    }}
                                >
                                    Gán
                                </Button>
                            </div>
                        </Form.Item>
                    )}
                </Form>
            </Modal>

            {/* Modal Xoá - đơn giản, CHỈ Admin thấy được nút này */}
            <Modal
                title={`Xoá "${deletingTask?.title ?? ''}"?`}
                open={!!deletingTask}
                onCancel={() => setDeletingTask(null)}
                onOk={handleConfirmDelete}
                okButtonProps={{ danger: true }}
                okText="Xoá"
                cancelText="Huỷ"
                confirmLoading={deleteMutation.isPending}
            >
                <Alert
                    type="warning"
                    showIcon
                    title="Hành động này chỉ Admin mới thực hiện được và không thể hoàn tác qua UI."
                    style={{ marginBottom: 12 }}
                />
                <Text>Bạn có chắc muốn xoá Công việc định kỳ này?</Text>
            </Modal>

            {/* Modal Khoá (Phase 5) - lockNote optional, KHÔNG bắt buộc lý do
                (PLAN mục 2.9). Mở khoá không cần Modal riêng, xem Popconfirm
                inline ở cột "Thao tác". */}
            <Modal
                title={`Khoá "${lockingTask?.title ?? ''}"?`}
                open={!!lockingTask}
                onCancel={() => {
                    setLockingTask(null);
                    setLockNoteInput('');
                }}
                onOk={handleConfirmLock}
                okText="Khoá"
                cancelText="Huỷ"
                confirmLoading={lockMutation.isPending}
            >
                <Text type="secondary" style={{ display: 'block', marginBottom: 8 }}>
                    Sau khi khoá, chỉ người có quyền &quot;Sửa khi đang khoá&quot; mới sửa được Công việc này (kể cả
                    đổi trạng thái/liên kết/Khách hàng/Phụ trách phụ). Có thể mở khoá lại bất kỳ lúc nào.
                </Text>
                <Input.TextArea
                    rows={3}
                    placeholder="Ghi chú lúc khoá (không bắt buộc)"
                    value={lockNoteInput}
                    onChange={(e) => setLockNoteInput(e.target.value)}
                    maxLength={500}
                    showCount
                />
            </Modal>

            {/* Modal Liên kết & Tiến độ (Phase 2) */}
            <TaskLinksModal open={!!linkingTask} onClose={() => setLinkingTask(null)} task={linkingTask} />
            <TaskCustomersModal open={!!customersTask} onClose={() => setCustomersTask(null)} task={customersTask} />

            {/* Modal Checklist con kiểu Trello (Phase 6) */}
            <TaskChecklistModal
                open={!!checklistingTask}
                onClose={() => setChecklistingTask(null)}
                task={liveChecklistTask}
            />

            {/* Modal Lịch sử audit (Phase 7, CUỐI) */}
            <TaskAuditLogsModal open={!!auditingTask} onClose={() => setAuditingTask(null)} task={auditingTask} />
        </div>
        </TaskFeedbackProvider>
    );
}

// Wrapper bắt buộc cho useSearchParams() trong Next.js App Router - nếu không
// có Suspense bọc ngoài, `next build` sẽ lỗi và chặn deploy Vercel (mirror
// đúng `customers/page.tsx` - đây là "property 'default' is missing" gặp khi
// build vì thiếu đúng khối này).
export default function PeriodicTasksPage() {
    return (
        <Suspense fallback={null}>
            <PeriodicTasksPageContent />
        </Suspense>
    );
}
