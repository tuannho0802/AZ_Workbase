'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';
import { REFERENCE_DATA_STALE_MS } from '@/lib/query-stale';
import {
  Card,
  Button,
  Space,
  Row,
  Col,
  Typography,
  Input,
  Select,
  DatePicker,
  App,
  Badge,
} from 'antd';
import { Tag } from '@/components/common/ThemedTag';
import {
  SearchOutlined, ReloadOutlined, HistoryOutlined,
  DeleteOutlined, ClearOutlined, ExclamationCircleOutlined,
} from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useRouter } from 'next/navigation';
import { periodicTaskAuditLogsApi } from '@/lib/api/periodic-task-audit-logs.api';
import {
  PeriodicTaskAuditLogGlobal,
  PeriodicTaskAuditLogFilters,
  PERIODIC_TASK_AUDIT_ACTION_META,
} from '@/lib/types/periodic-task-audit.types';
import { PERIODIC_TASK_FIELD_LABELS } from '@/components/periodic-tasks/TaskAuditLogsModal';
import { LazyAuditDiff } from '@/components/audit/LazyAuditDiff';
import { WeeklyLazySection, type WeekBucketDto } from '@/components/common/WeeklyLazySection';
import { PersonCell, TaskLink } from '@/components/periodic-tasks/TaskHistoryCells';
import { HistoryUserSelect, type HistoryUserOption } from '@/components/periodic-tasks/HistoryUserSelect';
import { useUsersList } from '@/lib/hooks/useUsers';
import dayjs from 'dayjs';
import { useMyPermissions } from '@/lib/hooks/useMyPermissions';
import { RetentionSettingsPanel } from '@/components/system/RetentionSettingsPanel';
import { getApiErrorMessage } from '@/lib/utils/error-message.util';
import { CleanupRangesModal } from '@/components/audit/CleanupRangesModal';

const { Text, Title } = Typography;
const { RangePicker } = DatePicker;

const TaskHistoryMobileCard = ({ record }: { record: PeriodicTaskAuditLogGlobal }) => {
  const meta = PERIODIC_TASK_AUDIT_ACTION_META[record.action];
  const [showDiff, setShowDiff] = useState(false);

  return (
    <Card size="small" variant="outlined" style={{ marginBottom: 8 }}>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 }}>
        {meta ? <Tag color={meta.color} style={{ fontSize: 11 }}>{meta.label}</Tag> : <Tag style={{ fontSize: 11 }}>{record.action}</Tag>}
        <Text type="secondary" style={{ fontSize: 11 }}>
          {dayjs(record.createdAt).format('HH:mm:ss DD/MM/YYYY')}
        </Text>
      </div>

      <div style={{ marginBottom: 6 }}>
        <TaskLink task={record.task} />
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'auto 1fr', gap: '4px 8px', alignItems: 'center' }}>
        <Text type="secondary" style={{ fontSize: 11 }}>Thực hiện</Text>
        {record.user ? (
          <PersonCell compact person={record.user} hint={record.task.primaryAssignee?.id === record.userId ? 'Người phụ trách' : undefined} />
        ) : (
          <Text style={{ fontSize: 12 }}>{`User #${record.userId}`}</Text>
        )}
        <Text type="secondary" style={{ fontSize: 11 }}>Phụ trách</Text>
        <PersonCell compact person={record.task.primaryAssignee} />
      </div>

      <div style={{ marginTop: 8 }}>
        <Button type="link" size="small" style={{ padding: 0 }} onClick={() => setShowDiff((v) => !v)}>
          {showDiff ? 'Ẩn chi tiết' : 'Xem chi tiết'}
        </Button>
        {showDiff && (
          <LazyAuditDiff
            logId={record.id}
            action={record.action}
            scope="task-audit"
            fetchDetail={periodicTaskAuditLogsApi.getGlobalDetail}
            extraFieldLabels={PERIODIC_TASK_FIELD_LABELS}
          />
        )}
      </div>
    </Card>
  );
};

/**
 * Trang "Lịch sử Công việc định kỳ" - mirror ĐÚNG `/audit-logs` (Nhật ký hệ
 * thống chung, `audit.controller.ts`) nhưng nguồn dữ liệu là
 * `periodic_task_audit_logs` (RIÊNG của module "Công việc định kỳ"). Trước
 * đây lịch sử CHỈ xem được theo TỪNG Task (`TaskAuditLogsModal`, `GET /:id/
 * audit-logs`) - trang này gộp log của MỌI Task trong phạm vi scope người
 * xem (BE tự lọc qua `PeriodicTaskAccessHelper.applyViewFilter()`, FE không
 * cần tự lọc), có filter đủ bộ + bulk xoá/dọn dẹp theo khoảng ngày.
 *
 * Permission: `periodic_tasks.audit_view` để xem (permission RIÊNG, đã tách
 * khỏi `periodic_tasks.view` qua migration `SplitPeriodicTasksAuditViewPermission`
 * - trước đây tái dùng chung với trang "Công việc định kỳ" nên Admin không
 * bật/tắt độc lập được), `periodic_tasks.delete` (vốn chỉ seed Admin, xem
 * PERMISSIONS.md) để bulk xoá/dọn dẹp - mirror `audit.manage` của trang
 * `/audit-logs`.
 */
// [AGENT] NEW: tham chiếu ổn định khi chưa có dữ liệu.
const EMPTY_ACTIONS: string[] = [];

export default function TaskHistoryPage() {
  const { can, scope, isLoading: permissionsLoading } = useMyPermissions();

  const [isMobile, setIsMobile] = useState(false);
  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < 768);
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  const { user } = useAuthStore();
  const router = useRouter();
  const { message, modal } = App.useApp();
  // Bulk-xoá/dọn dẹp log CHỈ cho scope 'all' (BE cũng chặn) - scope 'own' chỉ để xoá Task của mình.
  const canManage = can('periodic_tasks.delete') && scope('periodic_tasks.delete') === 'all';
  const [cleanupOpen, setCleanupOpen] = useState(false);

  useEffect(() => {
    if (!permissionsLoading && user && !can('periodic_tasks.audit_view')) {
      message.warning('Bạn không có quyền truy cập trang này');
      router.replace('/customers');
    }
    // `can` từ useMyPermissions KHÔNG memoized (hàm mới mỗi render) - thêm vào
    // deps sẽ khiến effect này chạy lại mỗi render, không infinite loop
    // nhưng dư thừa. Bỏ qua theo đúng pattern đã dùng ở effect fetchLogs bên dưới.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [user, permissionsLoading, router, message]);

  // ── State ──────────────────────────────────────────────────────────────
  const [logs, setLogs] = useState<PeriodicTaskAuditLogGlobal[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [page, setPage] = useState(1);
  // ⚠️ WEEK-MODE (đồng bộ `/audit-logs` - yêu cầu người dùng: "1 trang = 4
  // tuần") - thay `pageSize` (số BẢN GHI/trang) bằng `weeksPerPage` (số
  // TUẦN/trang), xem `PeriodicTaskAuditLogFilters.weeksPerPage`.
  const [weeksPerPage, setWeeksPerPage] = useState(4);
  const [totalWeeks, setTotalWeeks] = useState(0);
  const [truncated, setTruncated] = useState(false);
  // Week-mode 2 pha (xem WeeklyLazySection): PHA 1 = `weeks`, PHA 2 dùng lại `weekFilters`.
  const [weeks, setWeeks] = useState<WeekBucketDto[]>([]);
  const [weekFilters, setWeekFilters] = useState<PeriodicTaskAuditLogFilters>({});
  const [fetchToken, setFetchToken] = useState(0);
  // [AGENT] OLD CODE (giữ để rollback): useState + useEffect(() => periodicTaskAuditLogsApi.getActions().then(setAvailableActions), [])
  // -> mỗi lần mở trang gọi lại 1 request. NEW: React Query, cache 5 phút trong 1 phiên SPA.
  const { data: availableActionsData } = useQuery({
    queryKey: ['periodic-audit-meta', 'actions'],
    queryFn: () => periodicTaskAuditLogsApi.getActions(),
    staleTime: REFERENCE_DATA_STALE_MS,
  });
  const availableActions = availableActionsData ?? EMPTY_ACTIONS;
  const [selectedRowKeys, setSelectedRowKeys] = useState<React.Key[]>([]);

  // Filters - 3 ô tìm TÁCH RIÊNG (trước là 1 ô chung "tên Công việc/người thực hiện" dễ ra kết quả lẫn lộn):
  // tên Công việc (chỉ tên Task) / người THỰC HIỆN hành động (đúng người đó) / người PHỤ TRÁCH chính hoặc phụ của Task.
  const [taskTitle, setTaskTitle] = useState('');
  const [actorId, setActorId] = useState<number | undefined>();
  const [assigneeId, setAssigneeId] = useState<number | undefined>();
  const { users: userList, isLoading: usersLoading } = useUsersList();
  const userOptions = userList as HistoryUserOption[];
  const [filterAction, setFilterAction] = useState<string | undefined>();
  const [dateRange, setDateRange] = useState<[dayjs.Dayjs | null, dayjs.Dayjs | null] | null>(null);

  const fetchLogs = useCallback(async (pg = page, wpp = weeksPerPage) => {
    setLoading(true);
    try {
      const filters: PeriodicTaskAuditLogFilters = {
        page: pg,
        weeksPerPage: wpp,
        taskTitle: taskTitle.trim() || undefined,
        userId: actorId,
        assigneeId,
        action: filterAction,
        fromDate: dateRange?.[0]?.startOf('day').toISOString(),
        toDate: dateRange?.[1]?.endOf('day').toISOString(),
      };
      const res = await periodicTaskAuditLogsApi.getGlobal(filters);
      setLogs(res?.data ?? []);
      setWeeks(res?.weeks ?? []);
      setWeekFilters(filters);
      setFetchToken((t) => t + 1);
      setTotal(res?.total ?? 0);
      setTotalWeeks(res?.totalWeeks ?? 0);
      setTruncated(!!res?.truncated);
    } catch (error) {
      message.error(getApiErrorMessage(error, 'Không thể tải lịch sử Công việc định kỳ'));
      setLogs([]);
      setWeeks([]);
    } finally {
      setLoading(false);
    }
  }, [page, weeksPerPage, taskTitle, actorId, assigneeId, filterAction, dateRange, message]);

  // PHA 2: lấy đúng bản ghi của 1 tuần khi panel được mở.
  const fetchWeekLogs = useCallback(
    async (weekStart: string, weekPage: number, weekLimit: number) => {
      const r = await periodicTaskAuditLogsApi.getGlobal({ ...weekFilters, weekStart, weekPage, weekLimit });
      return { data: r?.data ?? [], weekTotal: r?.weekTotal };
    },
    [weekFilters],
  );

  // [AGENT] OLD CODE (giữ lại để rollback):
  // useEffect(() => {
  //   if (user && can('periodic_tasks.audit_view')) {
  //     fetchLogs(page, weeksPerPage);
  //   }
  // }, [page, weeksPerPage, fetchLogs, user]);
  // NEW (giảm request thừa/304): `fetchLogs` đổi identity mỗi khi gõ `search`/đổi `filterAction`/`dateRange`/`message`
  // -> effect cũ bắn lại GET /periodic-tasks/audit-logs ở MỖI lần đổi (log: 4 request trong 0,6 s), rồi bấm "Lọc" lại bắn thêm.
  // Giờ chỉ tải khi đổi trang/số tuần-mỗi-trang/user; bộ lọc chỉ áp dụng khi bấm "Lọc"/Enter/Reset (đã có sẵn).
  const fetchLogsRef = useRef(fetchLogs);
  fetchLogsRef.current = fetchLogs; // luôn là bản mới nhất (bộ lọc hiện tại) khi effect/timeout chạy
  // FIX: thêm `canViewAudit` vào deps - trước đây nếu quyền (my-permissions) tải về SAU lần render đầu (vừa đăng nhập /
  // cache trống) thì effect đã chạy lúc can()=false và không chạy lại -> trang báo "Chưa có lịch sử" tới khi bấm Lọc.
  const canViewAudit = !permissionsLoading && can('periodic_tasks.audit_view');
  useEffect(() => {
    if (user && canViewAudit) {
      fetchLogsRef.current(page, weeksPerPage);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [page, weeksPerPage, user, canViewAudit]);

  // ── Handlers ───────────────────────────────────────────────────────────
  // [AGENT] OLD CODE: const handleSearch = () => { setPage(1); fetchLogs(1, weeksPerPage); };
  // NEW: đang ở trang >1 thì chỉ setPage(1) (effect trên sẽ tải đúng 1 lần) - trước đây vừa gọi tay vừa chạy effect = 2 request.
  const handleSearch = () => { if (page !== 1) setPage(1); else fetchLogs(1, weeksPerPage); };
  const handleReset = () => {
    setTaskTitle(''); setActorId(undefined); setAssigneeId(undefined); setFilterAction(undefined); setDateRange(null);
    // [AGENT] OLD CODE: setPage(1); setTimeout(() => fetchLogs(1, weeksPerPage), 0); (closure cũ -> dựa vào effect cũ tải lại)
    // NEW: ref giữ fetchLogs ĐÃ cập nhật bộ lọc rỗng; ở trang 1 setPage(1) không kích effect nên phải tải tay.
    if (page !== 1) setPage(1);
    else setTimeout(() => fetchLogsRef.current(1, weeksPerPage), 0);
  };

  const handleBulkDelete = () => {
    if (selectedRowKeys.length === 0) return;

    modal.confirm({
      title: 'Xác nhận xóa hàng loạt',
      icon: <ExclamationCircleOutlined color="red" />,
      content: (
        <div>
          <Text>Bạn có chắc chắn muốn xóa <b>{selectedRowKeys.length}</b> bản ghi lịch sử đã chọn?</Text>
          <p style={{ marginTop: 8, color: 'red' }}>Hành động này không thể hoàn tác. Vui lòng nhập &quot;XÁC NHẬN&quot; để tiếp tục:</p>
          <Input id="task-history-confirm-input" placeholder="XÁC NHẬN" />
        </div>
      ),
      onOk: async () => {
        const inputEl = document.getElementById('task-history-confirm-input') as HTMLInputElement;
        const input = inputEl ? inputEl.value : '';

        if (input !== 'XÁC NHẬN') {
          message.error('Mã xác nhận không đúng');
          return Promise.reject();
        }

        try {
          const idsToDelete = [...selectedRowKeys] as number[];
          await periodicTaskAuditLogsApi.bulkDelete(idsToDelete);

          message.success(`Đã xóa thành công ${idsToDelete.length} bản ghi`);
          setSelectedRowKeys([]);
          setLogs((prev) => prev.filter((log) => !idsToDelete.includes(log.id)));
          fetchLogs();
        } catch (error) {
          message.error(getApiErrorMessage(error, 'Không thể xóa lịch sử đã chọn'));
        }
      },
    });
  };

  /* [AGENT] OLD CODE (xoá 1 khoảng bằng modal.confirm, gửi toISOString() dễ lệch múi giờ; giữ lại để rollback — thay bằng CleanupRangesModal, endpoint DELETE .../cleanup cũ vẫn còn ở BE):
  const handleCleanupRange = () => {
    let range: [dayjs.Dayjs | null, dayjs.Dayjs | null] | null = null;
    modal.confirm({
      title: 'Xóa lịch sử theo khoảng thời gian',
      content: (
        <div style={{ marginTop: 16 }}>
          <Text type="secondary">Vui lòng chọn khoảng thời gian cần dọn dẹp:</Text>
          <div style={{ marginTop: 8 }}>
            <RangePicker onChange={(v) => { range = v as [dayjs.Dayjs | null, dayjs.Dayjs | null] | null; }} />
          </div>
          <p style={{ marginTop: 16, color: 'red' }}>Vui lòng nhập &quot;XÁC NHẬN&quot; để thực hiện xóa:</p>
          <Input id="task-history-cleanup-confirm" placeholder="XÁC NHẬN" />
        </div>
      ),
      onOk: async () => {
        if (!range || !range[0] || !range[1]) {
          message.error('Vui lòng chọn khoảng thời gian');
          return Promise.reject();
        }

        const inputEl = document.getElementById('task-history-cleanup-confirm') as HTMLInputElement;
        const input = inputEl ? inputEl.value : '';

        if (input !== 'XÁC NHẬN') {
          message.error('Mã xác nhận không đúng');
          return Promise.reject();
        }

        try {
          const res = await periodicTaskAuditLogsApi.cleanupByRange(
            range[0].format('YYYY-MM-DD'),
            range[1].format('YYYY-MM-DD'),
          );
          message.success(`Đã dọn dẹp thành công ${res?.count ?? 0} bản ghi`);
          fetchLogs();
        } catch (error) {
          message.error(getApiErrorMessage(error, 'Không thể dọn dẹp lịch sử'));
        }
      },
    });
  };
  */

  // ── Table definitions ──────────────────────────────────────────────────
  const columns: ColumnsType<PeriodicTaskAuditLogGlobal> = [
    {
      title: 'Thời gian',
      dataIndex: 'createdAt',
      key: 'createdAt',
      width: 160,
      render: (val: string) => (
        <Space orientation="vertical" size={0}>
          <Text style={{ fontSize: 13, fontWeight: 500 }}>{dayjs(val).format('HH:mm:ss')}</Text>
          <Text type="secondary" style={{ fontSize: 11 }}>{dayjs(val).format('DD/MM/YYYY')}</Text>
        </Space>
      ),
    },
    {
      title: 'Công việc',
      key: 'task',
      width: 240,
      // Bấm tên -> mở đúng Task ở trang Công việc định kỳ (tự lọc đúng kỳ, tô sáng, mở chi tiết).
      render: (_, record) => <TaskLink task={record.task} />,
    },
    {
      title: 'Người phụ trách',
      key: 'assignee',
      width: 190,
      render: (_, record) => <PersonCell person={record.task.primaryAssignee} />,
    },
    {
      title: 'Người thực hiện',
      key: 'user',
      width: 210,
      render: (_, record) => (
        <PersonCell
          person={record.user}
          // Người bấm action cũng chính là người phụ trách -> nhãn nhỏ để phân biệt nhanh với người khác sửa hộ.
          hint={record.user && record.task.primaryAssignee?.id === record.userId ? 'Chính người phụ trách' : undefined}
        />
      ),
    },
    {
      title: 'Hành động',
      key: 'action',
      width: 180,
      render: (_, record) => {
        const meta = PERIODIC_TASK_AUDIT_ACTION_META[record.action];
        return meta ? <Tag color={meta.color}>{meta.label}</Tag> : <Tag>{record.action}</Tag>;
      },
    },
  ];

  const rowSelection = canManage ? {
    selectedRowKeys,
    onChange: (keys: React.Key[]) => setSelectedRowKeys(keys),
  } : undefined;

  if (permissionsLoading || !can('periodic_tasks.audit_view')) {
    return null;
  }

  // ── UI ────────────────────────────────────────────────────────────────
  return (
    <div>
      <Row justify="space-between" align="middle" style={{ marginBottom: 20 }}>
        <Col>
          <Title level={4} style={{ margin: 0 }}>
            <HistoryOutlined style={{ marginRight: 8, color: '#1890ff' }} />
            Lịch sử Công việc
          </Title>
          <Text type="secondary">Toàn bộ log thay đổi của mọi Công việc định kỳ trong phạm vi quyền của bạn.</Text>
        </Col>
        <Col>
          <Space>
            {canManage && (
              <>
                <Button danger icon={<ClearOutlined />} onClick={() => setCleanupOpen(true)}>
                  Dọn dẹp theo thời gian
                </Button>
                {selectedRowKeys.length > 0 && !isMobile && (
                  <Button type="primary" danger icon={<DeleteOutlined />} onClick={handleBulkDelete}>
                    Xóa đã chọn ({selectedRowKeys.length})
                  </Button>
                )}
              </>
            )}
            <Badge count={total} overflowCount={99999} color="#1890ff" />
          </Space>
        </Col>
      </Row>

      {/* Filters */}
      <Card variant="outlined" style={{ marginBottom: 16, borderRadius: 8 }}>
        <Row gutter={[12, 12]} align="middle">
          <Col xs={24} md={12} xl={5}>
            <Input
              placeholder="Tên công việc..."
              aria-label="Tên công việc"
              prefix={<SearchOutlined />}
              value={taskTitle}
              onChange={(e) => setTaskTitle(e.target.value)}
              onPressEnter={handleSearch}
              allowClear
            />
          </Col>
          <Col xs={24} sm={12} md={6} xl={4}>
            <HistoryUserSelect
              users={userOptions}
              loading={usersLoading}
              value={actorId}
              onChange={setActorId}
              placeholder="Người thực hiện"
              ariaLabel="Người thực hiện hành động"
            />
          </Col>
          <Col xs={24} sm={12} md={6} xl={4}>
            <HistoryUserSelect
              users={userOptions}
              loading={usersLoading}
              value={assigneeId}
              onChange={setAssigneeId}
              placeholder="Phụ trách chính/phụ"
              ariaLabel="Người phụ trách chính hoặc phụ"
            />
          </Col>
          <Col xs={24} sm={12} md={8} xl={3}>
            <Select
              placeholder="Loại hành động"
              value={filterAction}
              onChange={setFilterAction}
              allowClear
              style={{ width: '100%' }}
              options={availableActions.map((a) => ({
                label: PERIODIC_TASK_AUDIT_ACTION_META[a]
                  ? <Tag color={PERIODIC_TASK_AUDIT_ACTION_META[a].color} style={{ marginInlineEnd: 0 }}>{PERIODIC_TASK_AUDIT_ACTION_META[a].label}</Tag>
                  : <Tag style={{ marginInlineEnd: 0 }}>{a}</Tag>,
                value: a,
              }))}
            />
          </Col>
          <Col xs={24} sm={12} md={10} xl={6}>
            <RangePicker
              style={{ width: '100%' }}
              format="DD/MM/YYYY"
              value={dateRange}
              onChange={(v) => setDateRange(v as [dayjs.Dayjs | null, dayjs.Dayjs | null] | null)}
            />
          </Col>
          <Col xs={24} md={6} xl={2}>
            <Space>
              <Button type="primary" onClick={handleSearch}>Lọc</Button>
              <Button icon={<ReloadOutlined />} onClick={handleReset} />
            </Space>
          </Col>
        </Row>
      </Card>

      {/* ⚠️ MỚI (yêu cầu người dùng: đồng bộ y hệt `/audit-logs` - gom theo
          tuần bằng `WeeklyCollapseSection`, phân trang thật giữ nguyên). */}
      {isMobile ? (
        <div style={{ padding: '0 4px' }}>
          <WeeklyLazySection<PeriodicTaskAuditLogGlobal>
            weeks={weeks}
            fetchWeek={fetchWeekLogs}
            resetKey={fetchToken}
            rowKey="id"
            columns={columns}
            isMobile
            loading={loading}
            emptyText="Chưa có lịch sử ghi nhận"
            renderMobileCard={(record) => <TaskHistoryMobileCard key={record.id} record={record} />}
            pagination={{
              current: page, pageSize: weeksPerPage, total: totalWeeks,
              showTotal: (t) => `${t} tuần (${total.toLocaleString()} bản ghi)`,
              onChange: (p, ps) => { setPage(p); setWeeksPerPage(ps || weeksPerPage); },
            }}
          />
        </div>
      ) : (
        <Card variant="outlined" style={{ borderRadius: 8 }}>
            <WeeklyLazySection<PeriodicTaskAuditLogGlobal>
              weeks={weeks}
              fetchWeek={fetchWeekLogs}
              resetKey={fetchToken}
              rowKey="id"
              columns={columns}
            loading={loading}
            size="middle"
            rowSelection={rowSelection}
              emptyText="Chưa có lịch sử ghi nhận"
            expandable={{
              expandedRowRender: (record) => (
                <div style={{ padding: '0 48px 16px' }}>
                  <LazyAuditDiff
                    logId={record.id}
                    action={record.action}
                    scope="task-audit"
                    fetchDetail={periodicTaskAuditLogsApi.getGlobalDetail}
                    extraFieldLabels={PERIODIC_TASK_FIELD_LABELS}
                  />
                </div>
              ),
              rowExpandable: () => true, // list không còn trả oldData/newData -> fetch lazy khi mở
            }}
            pagination={{
              current: page, pageSize: weeksPerPage, total: totalWeeks, showSizeChanger: true,
              pageSizeOptions: ['2', '4', '8'],
              showTotal: (t) => `Tổng cộng ${t} tuần (${total.toLocaleString()} bản ghi)`,
              onChange: (p, ps) => { setPage(p); setWeeksPerPage(ps); },
            }}
          />
        </Card>
      )}

      {can('audit.manage') && (
        <div style={{ marginTop: 24 }}>
          <RetentionSettingsPanel />
        </div>
      )}

      {/* PLAN_RETENTION Phase 2 (A2): đúng điều kiện canManage hiện có của trang này. */}
      {canManage && (
        <CleanupRangesModal
          open={cleanupOpen}
          onClose={() => setCleanupOpen(false)}
          scope="task-audit"
          run={(payload, dryRun) => periodicTaskAuditLogsApi.cleanupRanges(payload, dryRun)}
          onDone={() => fetchLogs()}
        />
      )}
    </div>
  );
}
