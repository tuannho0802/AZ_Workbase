'use client';

import { passwordPolicyRules, PASSWORD_POLICY_HINT } from '@/lib/utils/password-policy';
import { PasswordExpiryField } from '@/components/users/PasswordExpiryField';
import { useState, useEffect, useRef } from 'react';
import {
  Table,
  Card,
  Button,
  Space,
  App,
  Modal,
  Form,
  Input,
  Select,
  Switch,
  Spin,
  Typography,
  Divider,
  Pagination,
  Tabs,
  Badge,
} from 'antd';
import { Tag } from '@/components/common/ThemedTag';
import {
  UserAddOutlined, EditOutlined, KeyOutlined,
  ReloadOutlined, MailOutlined, TeamOutlined, DeleteOutlined, CrownOutlined,
  IdcardOutlined, UnlockOutlined, DesktopOutlined,
} from '@ant-design/icons';

import { useAuthStore } from '@/lib/stores/auth.store';
import { useRouter } from 'next/navigation';
import { usersApi } from '@/lib/api/users.api';
import { useMyPermissions } from '@/lib/hooks/useMyPermissions';
import { useDepartments } from '@/lib/hooks/useDepartments';
import { usePositions } from '@/lib/hooks/usePositions';
import { useUsersList, invalidateUserLists } from '@/lib/hooks/useUsers';
import { useQueryClient } from '@tanstack/react-query';
import { PendingApprovalsTab } from './PendingApprovalsTab';
import { TrashTab } from './TrashTab';
import { LoginIpBlocksTab } from './LoginIpBlocksTab';
import { getApiErrorMessage } from '@/lib/utils/error-message.util';
import { useRoleColorMap, useRoleColors } from '@/lib/hooks/useRoleColorMap';
import { resolveEntityColor } from '@/lib/utils/entityColor';
import { useDebounce } from '@/lib/hooks/useDebounce';
import { ListFilterBar } from '@/components/common/ListFilterBar';
import { LoginLockTag } from '@/components/users/LoginLockTag';
import { UserSessionsModal } from '@/components/sessions/UserSessionsModal';
import { themeText } from '@/lib/user-settings/themed-colors';
import { scrollXOf } from '@/lib/utils/table-scroll';
import { UserLoginIpCell } from '@/components/security/UserLoginIpCell';


/**
 * Tag Trạng thái của 1 nhân viên: tài khoản tự đăng ký CHƯA duyệt (`approvalStatus='pending'`) hiện "Đang chờ duyệt"
 * (dù `isActive=true`), không được hiện "Đang hoạt động" vì chưa đăng nhập được. `short` = nhãn ngắn cho thẻ mobile.
 */
function renderUserStatusTag(record: { isActive?: boolean; approvalStatus?: string }, short = false) {
  if (record.approvalStatus === 'pending') return <Tag color="orange">Đang chờ duyệt</Tag>;
  if (record.approvalStatus === 'rejected') return <Tag color="red">Đã bị từ chối</Tag>;
  return record.isActive ? (
    <Tag color="green">{short ? 'Hoạt động' : 'Đang hoạt động'}</Tag>
  ) : (
    <Tag color="red">{short ? 'Bị khóa' : 'Không hoạt động'}</Tag>
  );
}

/** Dòng nhân viên tối thiểu cần cho nút Mở khoá. */
type UnlockableUser = { id: number; name: string };

const { Text } = Typography;

// ── mobile card ──────────────────────────────────────────────────────────────
function UserMobileCard({
  record,
  roleMap,
  onEdit,
  onResetPass,
  onDelete,
  canManage,
  canDelete,
  canUnlock,
  onUnlock,
  onLockExpire,
  canSessions,
  onSessions,
}: {
  record: any;
  roleMap: Map<string, string>;
  onEdit: (r: any) => void;
  onResetPass: (r: any) => void;
    onDelete: (r: any) => void;
  /** Có `users.manage` - quyết định nút "Sửa"/"Reset Pass" (đối xứng cột Thao tác ở bảng desktop). */
  canManage: boolean;
    canDelete: boolean;
  canUnlock: boolean;
  onUnlock: (r: UnlockableUser) => void;
  onLockExpire: () => void;
  /** P5: hiện nút "Thiết bị" (đã loại trừ trường hợp BE sẽ 403: Manager + tài khoản Admin). */
  canSessions: boolean;
  onSessions: (r: any) => void;
}) {
  const { getRoleColor } = useRoleColorMap();
  return (
    <Card
      variant="outlined"
      style={{ marginBottom: 10 }}
      styles={{ body: { padding: '12px 14px' } }}
    >
      {/* Header */}
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start', marginBottom: 8 }}>
        <div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
            <div style={{ fontWeight: 600, fontSize: 14 }}>{record.name || '—'}</div>
            {record.employeeCode && (
              <Tag color="default" style={{ fontSize: 11, marginInlineEnd: 0 }}>{record.employeeCode}</Tag>
            )}
          </div>
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, marginTop: 2 }}>
            <MailOutlined style={{ fontSize: 11, color: '#8c8c8c' }} />
            <Text style={{ fontSize: 12, color: '#8c8c8c' }}>{record.email}</Text>
          </div>
        </div>
        <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'flex-end', gap: 4 }}>
          <Tag color={getRoleColor(record.role)}>{roleMap.get(record.role) || record.role?.toUpperCase()}</Tag>
          {record.isRootAdmin && (
            <Tag color="gold" icon={<CrownOutlined />}>Root Admin</Tag>
          )}
          {renderUserStatusTag(record, true)}
          <LoginLockTag seconds={record.loginLockSeconds} onExpire={onLockExpire} lastLoginIp={record.lastLoginIp} lastLoginIpCountryCode={record.lastLoginIpCountryCode} />
        </div>
      </div>

      <Divider style={{ margin: '8px 0' }} />

      <div style={{ display: 'flex', flexDirection: 'column', gap: 3, marginBottom: 10 }}>
        <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
          <TeamOutlined style={{ fontSize: 12, color: '#8c8c8c' }} />
          <Text style={{ fontSize: 12, color: themeText('#595959') }}>
            {record.department?.name || 'Chưa có phòng ban'}
          </Text>
        </div>
        {/* ⚠️ MỚI - Vị trí (Position), đối xứng Phòng ban ở trên. CHỈ hiện
            dòng này khi user thực sự có gán Vị trí - tránh rối UI card cho
            phần lớn user hiện tại chưa có Vị trí nào (nullable, mới thêm). */}
        {record.position?.name && (
          <div style={{ display: 'flex', gap: 6, alignItems: 'center' }}>
            <IdcardOutlined style={{ fontSize: 12, color: '#8c8c8c' }} />
            <Text style={{ fontSize: 12, color: themeText('#595959') }}>{record.position.name}</Text>
          </div>
        )}
        <Text style={{ fontSize: 11, color: '#bfbfbf' }}>ID: {record.id}</Text>
        {record.loginIps && <UserLoginIpCell loginIps={record.loginIps} email={record.email} compact />}
        {canSessions && <Text style={{ fontSize: 12, color: themeText('#595959') }}>Thiết bị đăng nhập: {record.sessionCount ?? 0}</Text>}
      </div>

      {canSessions && (
        <Button
          size="small"
          icon={<DesktopOutlined />}
          block
          style={{ marginBottom: 8 }}
          onClick={() => onSessions(record)}
        >
          Thiết bị đăng nhập
        </Button>
      )}

      {canUnlock && record.loginLockSeconds > 0 && (
        <Button
          size="small"
          type="primary"
          icon={<UnlockOutlined />}
          block
          style={{ marginBottom: 8 }}
          onClick={() => onUnlock(record)}
        >
          Mở khoá đăng nhập
        </Button>
      )}

      {/* FIX (rà soát quyền UI): trước đây 2 nút "Sửa"/"Reset Pass" trên thẻ mobile hiện VÔ ĐIỀU KIỆN - người chỉ có
          `users.view` (không có `users.manage`) vẫn thấy và mở được form sửa/đặt lại mật khẩu (bấm Lưu mới bị BE 403),
          trong khi bảng desktop đã ẩn đúng theo `canManage`. */}
      <div style={{ display: 'flex', gap: 8 }}>
        {canManage && (
          <Button
            size="small"
            icon={<EditOutlined />}
            style={{ flex: 1 }}
            onClick={() => onEdit(record)}
          >
            Sửa
          </Button>
        )}
        {canManage && (
          <Button
            size="small"
            icon={<KeyOutlined />}
            style={{ flex: 1 }}
            onClick={() => onResetPass(record)}
          >
            Reset Pass
          </Button>
        )}
        {canDelete && (
          <Button
            size="small"
            danger
            icon={<DeleteOutlined />}
            onClick={() => onDelete(record)}
          />
        )}
      </div>
    </Card>
  );
}

// ── main page ────────────────────────────────────────────────────────────────
export default function UsersPage() {
  const queryClient = useQueryClient();
  const [users, setUsers] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [isMobile, setIsMobile] = useState(false);

  const { message, modal } = App.useApp();

  const [isModalOpen, setIsModalOpen] = useState(false);
  const [isResetOpen, setIsResetOpen] = useState(false);
  // FIX (bấm đúp / Enter 2 lần): trước đây Modal Thêm/Sửa và Modal Reset Pass KHÔNG có `confirmLoading` cũng không
  // chặn gửi lặp -> bấm OK 2 lần nhanh tạo 2 request POST /users (nhân viên trùng hoặc lần 2 báo lỗi "email đã tồn
  // tại" dù lần 1 đã thành công). State để hiện loading trên nút, ref để chặn ngay cả khi 2 lần bấm rơi vào cùng 1
  // lượt render (state chưa kịp cập nhật).
  const [saving, setSaving] = useState(false);
  const savingRef = useRef(false);
  const [resetSaving, setResetSaving] = useState(false);
  const resetSavingRef = useRef(false);
  // FIX (phản hồi về sai thứ tự): chỉ áp kết quả của lần gọi `fetchUsers` MỚI NHẤT - đổi filter/trang/gõ tìm kiếm
  // nhanh sinh nhiều request song song, request cũ về sau trước đây đè lên danh sách của filter mới.
  const fetchSeqRef = useRef(0);
  const [editingUser, setEditingUser] = useState<any>(null);
  // P5: nhân viên đang mở modal "Thiết bị đăng nhập".
  const [sessionsUser, setSessionsUser] = useState<{ id: number; name: string } | null>(null);
  const [form] = Form.useForm();
  const [resetForm] = Form.useForm();
  const { departments } = useDepartments();
  // ⚠️ MỚI - Vị trí (Position), đối xứng `departments` ở trên. Dùng cho
  // Select trong Modal Thêm/Sửa - cột "Vị trí" ở bảng đọc thẳng từ object
  // quan hệ `record.position` (GET /users đã JOIN sẵn), không cần tra map.
  const { positions } = usePositions();
  // ⚠️ MỚI (migration AddLeaveApproverOverrideToUsers1781700000000) - danh
  // sách Manager để chọn "Người duyệt nghỉ phép (ngoại lệ)" trong Modal
  // Sửa. Chỉ liệt kê role='manager' vì override chỉ có tác dụng khi
  // approver đang giữ scope='department' cho permission
  // `leave_requests.approve` (xem LeaveRequestsService.isEligibleApprover) -
  // chọn user role khác vẫn lưu được (BE không ép cứng) nhưng sẽ KHÔNG có
  // tác dụng, nên không đưa vào danh sách để tránh Admin chọn nhầm.
  const { users: managerOptions } = useUsersList('manager');
  // Màu Tag theo Role (đọc từ `roles.color` do Admin cấu hình ở /phan-quyen,
  // xem `useRoleColorMap.ts`) - dùng cho cột "Chức vụ" ở bảng desktop bên
  // dưới. `UserMobileCard` tự gọi hook riêng của nó (không nhận prop này) vì
  // đó là 1 function component tách biệt, không chung scope với UsersPage.
  const { getRoleColor } = useRoleColorMap();
  const { user } = useAuthStore();
  const router = useRouter();
  const [pendingCount, setPendingCount] = useState(0);
  const [trashCount, setTrashCount] = useState(0);
  const [activeTab, setActiveTab] = useState<string>('list');

  // Search/filter tab "Danh sách nhân viên" - SERVER-SIDE (khác các trang
  // Batch B) vì `/users` đã có phân trang thật (BE hỗ trợ sẵn role/
  // departmentId/isActive/search, trước đây FE chỉ gọi page/limit, bỏ phí
  // các filter đã có).
  const [userSearch, setUserSearch] = useState('');
  const debouncedUserSearch = useDebounce(userSearch, 500);
  const [filterRole, setFilterRole] = useState<string | undefined>();
  const [filterDepartmentId, setFilterDepartmentId] = useState<number | undefined>();
  // ⚠️ MỚI - đối xứng filterDepartmentId, đáp ứng yêu cầu bổ sung dropdown
  // "Vị trí" (BE /users nay đã hỗ trợ query positionId, xem users.service.ts).
  const [filterPositionId, setFilterPositionId] = useState<number | undefined>();
  const [filterIsActive, setFilterIsActive] = useState<boolean | undefined>();

  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < 768);
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  const fetchUsers = async () => {
    const seq = ++fetchSeqRef.current;
    setLoading(true);
    try {
      const res = await usersApi.getUsers({
        page,
        limit: pageSize,
        role: filterRole,
        departmentId: filterDepartmentId,
        positionId: filterPositionId,
        isActive: filterIsActive,
        search: debouncedUserSearch || undefined,
      });
      if (seq !== fetchSeqRef.current) return; // đã có request mới hơn - bỏ kết quả cũ
      if (res && res.data) {
        setUsers(res.data);
        setTotal(res.total);
      }
    } catch (err) {
      if (seq !== fetchSeqRef.current) return;
      console.error(err);
      message.error('Lấy danh sách nhân viên thất bại');
    } finally {
      if (seq === fetchSeqRef.current) setLoading(false);
    }
  };

  // Khớp PERMISSIONS.md §2.2 (đối chiếu trực tiếp code 2026-08-28):
  // GET/POST /users đã là @Roles(ADMIN, ASSISTANT, MANAGER) + BE tự lọc
  // theo phòng ban cho Manager (UsersAccessHelper.applyViewFilter) - KHÔNG
  // còn là Admin-only như comment cũ ở đây từng ghi (đã lỗi thời, gây bug:
  // Manager/Assistant bị chặn nhầm khỏi tab "Danh sách nhân viên" dù BE đã
  // cho phép từ trước). Đặt tên lại cho đúng ý nghĩa thay vì giữ "isAdmin"
  const { can, scope, isLoading: permissionsLoading } = useMyPermissions();
  // ⚠️ FIX BUG THẬT (403 "GET /api/roles" + dropdown "Vai trò" trống khi Manager
  // vào trang Nhân viên): trước đây dùng `useRoles()` (GET /roles) - route đòi
  // `roles.view`, Manager không có quyền này theo thiết kế (roles.view chỉ dành
  // cho admin/assistant, xem AddCustomRbacSystem migration). Ở đây chỉ cần
  // code/name/color để tô Tag + build dropdown, không cần ma trận quyền đầy đủ
  // -> dùng `useRoleColors()` (GET /roles/colors), route KHÔNG cần `roles.view`.
  const { roleColors, isLoading: rolesLoading } = useRoleColors();
  // ⚠️ MỚI - "Manager Full trừ Admin": BE (users.service.ts create()/update()/
  // approveUser()) đã CHẶN CỨNG việc gán role='admin' nếu người gọi không
  // phải Admin - đây chỉ là lớp UX đối xứng, ẩn hẳn option 'admin' khỏi dropdown
  // để Manager/Assistant không chọn nhầm rồi nhận 403 lúc submit. `roleMap` vẫn
  // giữ ĐẦY ĐỦ mọi role (kể cả admin) vì nó dùng để hiển thị đúng tên/Tag cho
  // các user ĐÃ là admin sẵn trong danh sách, không phải để build dropdown.
  const roleOptions = (roleColors || [])
    .filter(r => user?.role === 'admin' || r.code !== 'admin')
    .map(r => ({ value: r.code, label: r.name, color: resolveEntityColor(r.color) }));
  const roleMap = new Map((roleColors || []).map(r => [r.code, r.name]));
  const canAccessPage = can('users.view');
  const canManage = can('users.manage');
  // ⚠️ `users.delete` mặc định CHỈ Admin (khác `users.manage` - Admin/
  // Assistant/Manager) - tuỳ biến được qua "/phan-quyen", xem migration
  // `AddUserSoftDeleteAndProfilePermissions`. Nút "Xoá" + tab "Đã xoá" chỉ
  // hiện khi thực sự có quyền này, không hardcode role === 'admin'.
  const canDelete = can('users.delete');
  // P3.3: tab "IP bị khoá" cần `users.manage` phạm vi TOÀN HỆ THỐNG (khớp SecurityController: Manager scope
  // department bị BE chặn 403 nên FE ẩn hẳn tab, không lộ UI rồi báo lỗi).
  const canManageIpBlocks = canManage && (user?.role === 'admin' || scope('users.manage') === 'all');
  // P5: BE chặn Manager/role khác đăng xuất thiết bị của tài khoản role `admin` -> FE ẩn nút luôn, không để bấm rồi báo 403.
  // Quyền riêng `users.sessions` (mặc định chỉ Admin; cấp thêm ở trang Phân quyền) - thay cho `users.manage` cũ.
  const canSessionsPerm = can('users.sessions');
  const canViewSessionsOf = (record: { role?: string }) => canSessionsPerm && (record.role !== 'admin' || user?.role === 'admin');
  const canSeeFullList = canAccessPage;
  // ⚠️ MỚI (isRootAdmin) - toggle "Root Admin" trong Modal Thêm/Sửa CHỈ hiện
  // với người đang đăng nhập THẬT SỰ là Root Admin (khác `role === 'admin'`
  // - xem JSDoc User.isRootAdmin). BE (UsersService.create()/update()) mới
  // là nơi chặn thật sự nếu FE bị bypass.
  const isRootAdminCaller = !!user?.isRootAdmin;
  // ⚠️ MỚI (isRootAdmin - self-target & confirm password) - theo dõi giá trị
  // Switch "Root Admin" trong Modal theo thời gian thực để: (1) biết khi nào
  // caller thực sự ĐỔI trạng thái (khác giá trị gốc của record đang sửa) ->
  // chỉ lúc đó mới bắt buộc hiện ô "Mật khẩu hiện tại" và gửi kèm
  // `currentPassword` lên BE (khớp điều kiện BE chỉ đòi field này khi giá
  // trị THAY ĐỔI - xem UsersService.update()); (2) disable hẳn Switch khi
  // đang sửa CHÍNH MÌNH - BE đã chặn cứng (ForbiddenException nếu
  // `id === callerId`) nhưng vẫn ẩn/disable ở FE để tránh user bấm vào rồi
  // nhận lỗi 403 khó hiểu.
  const isRootAdminWatch = Form.useWatch('isRootAdmin', form);
  const isEditingSelf = !!(editingUser && user && editingUser.id === user.id);
  const isRootAdminChanged =
    !!editingUser && isRootAdminWatch !== undefined && !!isRootAdminWatch !== !!editingUser?.isRootAdmin;
  // ⚠️ MỚI - Root Admin CHỈ có ý nghĩa với role='admin' (BE cũng chặn cứng:
  // `UsersService.update()` ném BadRequestException "Root Admin chỉ áp dụng
  // cho role Admin" nếu gửi isRootAdmin=true mà role đích khác 'admin').
  // Trước đây Switch hiện với MỌI vai trò miễn caller là Root Admin - gây
  // khó hiểu khi sửa 1 nhân viên role khác (vd "Staff Marketing") vẫn thấy
  // toggle Root Admin dù bấm vào chắc chắn sẽ bị BE từ chối. Giờ chỉ render
  // khi vai trò ĐANG CHỌN trong Form (roleWatch - theo dõi realtime để cũng
  // ẩn/hiện ngay khi đổi Select "Vai trò", không cần đợi submit) là 'admin'.
  const roleWatch = Form.useWatch('role', form);
  const isTargetRoleAdmin = String(roleWatch ?? '').toLowerCase() === 'admin';

  useEffect(() => {
    if (!permissionsLoading && user && !canAccessPage) {
      message.error('Bạn không có quyền truy cập trang này');
      router.replace('/customers');
    }
  }, [user, canAccessPage, router, message, permissionsLoading]);

  useEffect(() => {
    if (canSeeFullList) {
      fetchUsers();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [canSeeFullList, page, pageSize, filterRole, filterDepartmentId, filterPositionId, filterIsActive, debouncedUserSearch]);

  // Reset về trang 1 khi đổi filter/search (tránh đứng ở trang trống nếu
  // tập kết quả mới có ít trang hơn trang đang đứng) - đối xứng pattern đã
  // dùng ở trash-can.
  useEffect(() => {
    setPage(1);
  }, [filterRole, filterDepartmentId, filterPositionId, filterIsActive, debouncedUserSearch]);

  // Trước đây đẩy về tab "Chờ duyệt" cho MỌI role không phải Admin - giờ
  // Assistant/Manager cũng thấy được tab "Danh sách nhân viên" nên chỉ cần
  // đẩy về khi thực sự không xem được tab list (về lý thuyết không còn xảy
  // ra nữa vì canAccessPage đã lọc từ trước, giữ lại cho chắc/phòng hờ).
  // FIX: chờ quyền tải xong - trước đây lúc `my-permissions` còn đang tải, `can()` trả false nên tab bị đẩy
  // sang "Chờ duyệt" và KHÔNG quay lại "Danh sách nhân viên" khi quyền về (người dùng phải tự bấm lại tab).
  useEffect(() => {
    if (user && !permissionsLoading && !canSeeFullList) setActiveTab('pending');
  }, [user, permissionsLoading, canSeeFullList]);

  const openEdit = (record: any) => {
    setEditingUser(record);
    form.setFieldsValue({
      ...record,
      departmentId: record.department?.id || record.departmentId,
      // ⚠️ MỚI - đối xứng departmentId ở trên, lấy id từ object quan hệ
      // `position` (GET /users đã JOIN sẵn) ưu tiên, fallback về scalar
      // `positionId` thô nếu vì lý do gì đó object chưa được join.
      positionId: record.position?.id || record.positionId,
      // ⚠️ MỚI - scalar column thuần (không có relation object join sẵn
      // như department/position), đọc thẳng record.leaveApproverId.
      leaveApproverId: record.leaveApproverId ?? undefined,
    });
    setIsModalOpen(true);
  };

  const openResetPass = (record: any) => {
    setEditingUser(record);
    setIsResetOpen(true);
  };

  const handleSave = async (values: any) => {
    if (savingRef.current) return;
    savingRef.current = true;
    setSaving(true);
    try {
      const payload: any = {
        name: values.name,
        phone: values.phone || undefined,
        role: String(values.role).toLowerCase(),
        departmentId: values.departmentId ? Number(values.departmentId) : undefined,
        // ⚠️ MỚI - đối xứng departmentId ở trên. `allowClear` nên gửi
        // `null` tường minh khi người dùng xoá lựa chọn (không phải
        // `undefined`) để BE thực sự XOÁ gán Vị trí cũ thay vì bỏ qua field
        // này (UpdateUserDto.positionId?: number | null - đã hỗ trợ null).
        positionId: values.positionId != null ? Number(values.positionId) : (editingUser ? null : undefined),
        // ⚠️ MỚI - đối xứng positionId ở trên: gửi `null` tường minh khi
        // Admin xoá lựa chọn lúc SỬA (để BE thực sự gỡ ngoại lệ), `undefined`
        // khi tạo mới và không chọn (không gửi field, để mặc định NULL).
        leaveApproverId: values.leaveApproverId != null ? Number(values.leaveApproverId) : (editingUser ? null : undefined),
        // Để trống -> KHÔNG gửi field này -> BE tự sinh mã kế tiếp
        // (generateNextEmployeeCode()). Có nhập tay -> BE tự check trùng,
        // ném lỗi rõ ràng nếu đã tồn tại (xem catch bên dưới).
        employeeCode: values.employeeCode?.trim() || undefined,
      };

      // ⚠️ MỚI (isRootAdmin) - CHỈ gửi field này khi người đang thao tác
      // thật sự là Root Admin (toggle chỉ hiện với họ - xem Form.Item bên
      // dưới) - tránh gửi `undefined`/giá trị cũ nhầm cho request của Admin
      // thường, dù BE cũng tự chặn lại (ForbiddenException) nếu lỡ gửi.
      if (isRootAdminCaller) {
        payload.isRootAdmin = !!values.isRootAdmin;
        // ⚠️ MỚI - chỉ gửi kèm currentPassword khi THỰC SỰ đổi trạng thái
        // Root Admin so với giá trị gốc (khớp điều kiện BE yêu cầu field
        // này - xem UsersService.update()). Gửi rỗng/không gửi khi không đổi
        // để tránh lộ mật khẩu lên network log không cần thiết.
        if (isRootAdminChanged) {
          payload.currentPassword = values.currentPassword;
        }
      }

      if (editingUser) {
        payload.isActive = values.isActive;
        await usersApi.updateUser(editingUser.id, payload);
        message.success('Cập nhật nhân viên thành công');
      } else {
        payload.email = values.email;
        payload.password = values.password;
        payload.passwordExpiryDays = values.passwordExpiryDays ?? null;
        payload.isActive = values.isActive ?? true;
        await usersApi.createUser(payload);
        message.success('Tạo nhân viên thành công');
      }

      setIsModalOpen(false);
      form.resetFields();
      fetchUsers();
      invalidateUserLists(queryClient); // 9C: danh sách nhân viên dùng chung cache 5 phút
    } catch (error: any) {
      const errorData = error.response?.data;
      if (errorData?.message) {
        if (Array.isArray(errorData.message)) {
          errorData.message.forEach((msg: string) => message.error(msg));
        } else {
          message.error(errorData.message);
        }
      } else {
        message.error('Có lỗi xảy ra khi lưu thông tin nhân viên');
      }
    } finally {
      savingRef.current = false;
      setSaving(false);
    }
  };

  const handleResetPassword = async (values: any) => {
    if (resetSavingRef.current) return;
    resetSavingRef.current = true;
    setResetSaving(true);
    try {
      await usersApi.resetPassword(editingUser.id, values);
      message.success('Đã đặt lại mật khẩu thành công');
      setIsResetOpen(false);
      resetForm.resetFields();
    } catch (error: any) {
      message.error(error.response?.data?.message || 'Lỗi khi đặt lại mật khẩu');
    } finally {
      resetSavingRef.current = false;
      setResetSaving(false);
    }
  };

  // Mở khoá đăng nhập sớm cho nhân viên đang bị khoá (sai mật khẩu quá 5 lần). BE (`users.manage` +
  // canManageUser) là nơi chặn thật sự; FE chỉ hiện nút khi `loginLockSeconds > 0`.
  const handleUnlockLogin = async (record: UnlockableUser) => {
    try {
      const res = await usersApi.unlockLogin(record.id);
      message.success(
        res?.lastLoginIp
          ? `Đã mở khoá đăng nhập cho "${record.name}" (IP đăng nhập gần nhất: ${res.lastLoginIp})`
          : `Đã mở khoá đăng nhập cho "${record.name}"`,
      );
      fetchUsers();
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Mở khoá thất bại'));
    }
  };

  // ── Xoá mềm (chuyển vào thùng rác) - nút "Xoá" ở bảng chính, đúng như
  // Profile page đã có (usersApi.softDeleteUser -> PATCH /users/:id/soft-
  // delete). BE tự chặn tự xoá chính mình (ForbiddenException) nên chỉ cần
  // ẩn nút với chính người đang đăng nhập cho UX gọn, không cần check lại
  // ở đây - vẫn an toàn dù có bấm được (BE là nguồn chặn thật sự).
  const handleSoftDelete = (record: any) => {
    modal.confirm({
      title: `Xoá tài khoản "${record.name}"?`,
      content: 'Tài khoản sẽ được chuyển vào thùng rác (tab "Đã xoá"), dữ liệu vẫn giữ nguyên và có thể khôi phục. Người này sẽ không đăng nhập được nữa ngay lập tức.',
      okText: 'Xoá (chuyển vào thùng rác)',
      okButtonProps: { danger: true },
      cancelText: 'Huỷ',
      onOk: async () => {
        try {
          await usersApi.softDeleteUser(record.id);
          message.success(`Đã chuyển "${record.name}" vào thùng rác`);
          fetchUsers();
          invalidateUserLists(queryClient);
        } catch (err) {
          message.error(getApiErrorMessage(err, 'Xoá thất bại'));
        }
      },
    });
  };

  const columns = [
    { title: 'ID', dataIndex: 'id', key: 'id', width: 60 },
    {
      title: 'Mã NV',
      dataIndex: 'employeeCode',
      key: 'employeeCode',
      width: 90,
      render: (val: string | null) => val || <Text type="secondary">—</Text>,
    },
    // Tối thiểu 170px: màn tablet (bảng cuộn ngang) tên không bị gãy 3-4 dòng.
    { title: 'Họ tên', dataIndex: 'name', key: 'name', width: 170 },
    // Độ rộng cố định cho mọi cột (+ scroll.x = tổng): trước đây Email / Phòng ban / Vị trí / Thao tác không có width
    // -> 1 email hay tên phòng ban dài chiếm 500px, cột Họ tên bị bóp còn ~80px (tên gãy mỗi chữ 1 dòng).
    { title: 'Email', dataIndex: 'email', key: 'email', width: 220, ellipsis: { showTitle: true } },
    {
      title: 'Chức vụ',
      dataIndex: 'role',
      width: 150,
      render: (role: string, record: any) => (
        <Space size={4} wrap>
          <Tag color={getRoleColor(role)}>{roleMap.get(role) || role?.toUpperCase()}</Tag>
          {record.isRootAdmin && (
            <Tag color="gold" icon={<CrownOutlined />}>Root Admin</Tag>
          )}
        </Space>
      )
    },
    {
      title: 'Phòng ban',
      dataIndex: ['department', 'name'],
      width: 160,
      render: (val: any, record: any) =>
        val ? <Tag color={resolveEntityColor(record.department?.color)}>{val}</Tag> : '-'
    },
    {
      title: 'Vị trí',
      dataIndex: ['position', 'name'],
      width: 130,
      render: (val: any, record: any) =>
        val ? <Tag color={resolveEntityColor(record.position?.color)}>{val}</Tag> : '-'
    },
    {
      title: 'Trạng thái',
      key: 'status',
      width: 140,
      render: (_: unknown, record: any) => (
        <Space size={4} wrap>
          {renderUserStatusTag(record)}
          <LoginLockTag seconds={record.loginLockSeconds} onExpire={fetchUsers} lastLoginIp={record.lastLoginIp} lastLoginIpCountryCode={record.lastLoginIpCountryCode} />
        </Space>
      ),
    },
    // USERS-IP-01: IP đăng nhập / thử đăng nhập / đăng ký - BE chỉ trả `loginIps` cho người quản lý nhân viên phạm vi
    // toàn hệ thống, nên cột chỉ hiện khi dữ liệu có trường này.
    ...(users.some((u) => u.loginIps) ? [{
      title: 'IP đăng nhập',
      key: 'loginIps',
      width: 300,
      render: (_: unknown, record: any) => <UserLoginIpCell loginIps={record.loginIps} email={record.email} compact />,
    }] : []),
    ...(canSessionsPerm ? [{
      title: 'Số thiết bị',
      key: 'sessionCount',
      width: 100,
      align: 'center' as const,
      render: (_: unknown, record: any) =>
        record.sessionCount > 0 ? <Tag color="blue" style={{ marginInlineEnd: 0 }}>{record.sessionCount}</Tag> : <Text type="secondary">0</Text>,
    }] : []),
    {
      title: 'Thao tác',
      key: 'action',
      width: 300,
      render: (_: any, record: any) => (
        <Space size={[8, 6]} wrap>
          {canManage && <Button size="small" icon={<EditOutlined />} onClick={() => openEdit(record)}>Sửa</Button>}
          {canViewSessionsOf(record) && (
            <Button size="small" icon={<DesktopOutlined />} onClick={() => setSessionsUser(record)}>Thiết bị</Button>
          )}
          {canManage && record.loginLockSeconds > 0 && (
            <Button size="small" type="primary" icon={<UnlockOutlined />} onClick={() => handleUnlockLogin(record)}>Mở khoá</Button>
          )}
          {canManage && <Button size="small" icon={<KeyOutlined />} onClick={() => openResetPass(record)}>Reset Pass</Button>}
          {/* ⚠️ MỚI (isRootAdmin) - ẩn nút xoá với record là Root Admin, xem
              chú thích ở UserMobileCard bên trên. */}
          {canDelete && record.id !== user?.id && !record.isRootAdmin && (
            <Button size="small" danger icon={<DeleteOutlined />} onClick={() => handleSoftDelete(record)}>Xoá</Button>
          )}
        </Space>
      ),
    },
  ].filter((c: any) => canManage || canDelete || c.key !== 'action');

  const userListFilters = (
    <ListFilterBar
      searchValue={userSearch}
      onSearchChange={setUserSearch}
      searchPlaceholder="Tìm theo tên, email, mã NV..."
      dropdowns={[
        {
          key: 'role',
          placeholder: 'Vai trò',
          value: filterRole,
          onChange: setFilterRole,
          options: roleOptions.map(r => ({
            value: r.value,
            label: <Tag color={r.color} style={{ marginInlineEnd: 0 }}>{r.label}</Tag>,
          })),
        },
        {
          key: 'department',
          placeholder: 'Phòng ban',
          value: filterDepartmentId,
          onChange: setFilterDepartmentId,
          options: departments.map((d) => ({
            value: Number(d.id),
            label: <Tag color={resolveEntityColor(d.color)} style={{ marginInlineEnd: 0 }}>{d.name}</Tag>,
          })),
        },
        {
          key: 'position',
          placeholder: 'Vị trí',
          value: filterPositionId,
          onChange: setFilterPositionId,
          options: positions.map((p) => ({
            value: p.id,
            label: <Tag color={resolveEntityColor(p.color)} style={{ marginInlineEnd: 0 }}>{p.name}</Tag>,
          })),
        },
        {
          key: 'isActive',
          placeholder: 'Trạng thái',
          value: filterIsActive,
          onChange: setFilterIsActive,
          options: [
            { value: true, label: <Tag color="green" style={{ marginInlineEnd: 0 }}>Đang hoạt động</Tag> },
            { value: false, label: <Tag color="red" style={{ marginInlineEnd: 0 }}>Không hoạt động</Tag> },
          ],
        },
      ]}
    />
  );

  const userListContent = (
    loading && users.length === 0 ? (
      <div className="flex justify-center items-center my-10 py-10">
        <Spin size="large" />
      </div>
    ) : isMobile ? (
      <>
        {users.length === 0 ? (
          <div style={{ padding: '24px 0', textAlign: 'center', color: '#8c8c8c' }}>
            Chưa có nhân viên nào
          </div>
        ) : (
          users.map(u => (
            <UserMobileCard
              key={u.id}
              record={u}
              roleMap={roleMap}
              onEdit={openEdit}
              onResetPass={openResetPass}
              onDelete={handleSoftDelete}
              canManage={canManage}
              canUnlock={canManage}
              onUnlock={handleUnlockLogin}
              onLockExpire={fetchUsers}
              canSessions={canViewSessionsOf(u)}
              onSessions={setSessionsUser}
              // ⚠️ MỚI (isRootAdmin) - ẩn nút xoá với record là Root Admin ở
              // FE cho gọn UX; BE (softDeleteUser/hardDeleteUser) mới là nơi
              // chặn thật sự (ForbiddenException) - xem users.service.ts.
              canDelete={canDelete && u.id !== user?.id && !u.isRootAdmin}
            />
          ))
        )}
        <Pagination
          current={page}
          pageSize={pageSize}
          total={total}
          size="small"
          simple
          onChange={p => setPage(p)}
          style={{ textAlign: 'center', marginTop: 12 }}
        />
      </>
    ) : (
      <Table
        columns={columns}
        dataSource={users}
        rowKey="id"
        loading={loading}
        scroll={{ x: scrollXOf(columns) }}
        pagination={{
          current: page,
          total: total,
          pageSize: pageSize,
          onChange: (p, s) => { setPage(p); setPageSize(s); }
        }}
      />
    )
  );

  // Admin/Assistant/Manager đều thấy tab "Danh sách nhân viên" (khớp
  // PERMISSIONS.md §2.2 - GET /users không còn Admin-only).
  const tabItems = [
    ...(canSeeFullList
      ? [
          {
            key: 'list',
            label: 'Danh sách nhân viên',
          children: (
            <>
              {userListFilters}
              {userListContent}
            </>
          ),
          },
        ]
      : []),
    {
      key: 'pending',
      label: (
        <Badge count={pendingCount} offset={[10, 0]} size="small">
          <span>Chờ duyệt đăng ký</span>
        </Badge>
      ),
      children: <PendingApprovalsTab onCountChange={setPendingCount} />,
    },
    // Tab "Đã xoá" (thùng rác) - chỉ hiện với ai có quyền `users.delete`
    // (mặc định chỉ Admin, tuỳ biến qua "/phan-quyen"), tách bạch khỏi
    // `canSeeFullList`/`users.view` vì đây là hành động NHẠY CẢM hơn hẳn
    // chỉ xem danh sách.
    ...(canDelete
      ? [
        {
          key: 'trash',
          label: (
            <Badge count={trashCount} offset={[10, 0]} size="small">
              <span>Đã xoá</span>
            </Badge>
          ),
          children: <TrashTab onCountChange={setTrashCount} onRestored={fetchUsers} />,
        },
      ]
      : []),
    // Tab "IP bị khoá" (P3.3).
    ...(canManageIpBlocks
      ? [{ key: 'ip-blocks', label: 'IP bị khoá', children: <LoginIpBlocksTab /> }]
      : []),
  ];

  return (
    <Card
      title="Quản lý nhân viên"
      extra={
        // Nút "Làm mới"/"Thêm nhân viên" chỉ liên quan tab danh sách nhân
        // viên - ẩn khi đang ở tab "Chờ duyệt" hoặc khi role không xem được
        // tab list, để tránh gây nhầm lẫn (bấm "Thêm nhân viên" trong lúc
        // đang xem danh sách chờ duyệt sẽ không hợp ngữ cảnh).
        canSeeFullList && activeTab === 'list' ? (
          <Space>
            {/* Mobile: rút gọn nút (icon "Làm mới", chữ "Thêm") - trước đây 2 nút đầy đủ đè tiêu đề thẻ còn "Q..". */}
            <Button icon={<ReloadOutlined />} onClick={() => window.location.reload()} title="Làm mới" aria-label="Làm mới">{isMobile ? null : 'Làm mới'}</Button>
            {canManage && (
              <Button
                type="primary"
                icon={<UserAddOutlined />}
                onClick={() => { setEditingUser(null); form.resetFields(); setIsModalOpen(true); }}
              >
                {isMobile ? 'Thêm' : 'Thêm nhân viên'}
              </Button>
            )}
          </Space>
        ) : undefined
      }
    >
      <Tabs activeKey={activeTab} onChange={setActiveTab} items={tabItems} />

      {/* Modal Thêm/Sửa */}
      <Modal
        title={editingUser ? 'Sửa thông tin nhân viên' : 'Thêm nhân viên mới'}
        open={isModalOpen}
        onCancel={() => setIsModalOpen(false)}
        onOk={() => form.submit()}
        confirmLoading={saving}
      >
        <Form form={form} layout="vertical" onFinish={handleSave}>
          <Form.Item
            name="email"
            label="Email"
            rules={[
              { required: !editingUser, message: 'Vui lòng nhập email' },
              { type: 'email', message: 'Email không hợp lệ' },
            ]}
          >
            <Input disabled={!!editingUser} placeholder="user@azworkbase.com" />
          </Form.Item>

          <Form.Item
            name="employeeCode"
            label="Mã nhân viên"
            tooltip="Để trống sẽ tự sinh mã kế tiếp dạng AZ001, AZ002..."
            rules={[
              {
                pattern: /^[A-Za-z0-9-]{1,20}$/,
                message: 'Mã nhân viên chỉ gồm chữ, số, dấu gạch ngang, tối đa 20 ký tự',
              },
            ]}
          >
            <Input placeholder="Để trống để tự sinh (AZ001, AZ002...)" />
          </Form.Item>

          <Form.Item
            name="name"
            label="Họ và tên"
            rules={[
              { required: true, message: 'Vui lòng nhập họ tên' },
              { min: 2, message: 'Họ tên phải có ít nhất 2 ký tự' },
            ]}
          >
            <Input placeholder="Nguyễn Văn A" />
          </Form.Item>

          <Form.Item
            name="phone"
            label="Số điện thoại"
            rules={[
              {
                pattern: /^(09|08|07|03|05)[0-9]{8}$/,
                message: 'Số điện thoại không hợp lệ',
              },
            ]}
          >
            <Input placeholder="0901234567" />
          </Form.Item>

          {!editingUser && (
            <Form.Item
              name="password"
              label="Mật khẩu"
              rules={passwordPolicyRules}
              extra={PASSWORD_POLICY_HINT}
            >
              <Input.Password placeholder="Password@123" />
            </Form.Item>
          )}
          {/* P6: tài khoản mới luôn bị buộc đổi mật khẩu ở lần đăng nhập đầu; chọn thêm hạn mật khẩu (mặc định vô hạn). */}
          {!editingUser && <PasswordExpiryField />}

          <Form.Item
            name="role"
            label="Vai trò"
            rules={[{ required: true, message: 'Vui lòng chọn vai trò' }]}
          >
            <Select
              placeholder="Chọn vai trò"
              loading={rolesLoading}
              // FIX: BE chặn cứng tự đổi role của chính mình (UsersService.update(): ForbiddenException khi
              // id === callerId và role khác role hiện có) - khoá ô ở FE để không chọn được rồi mới nhận 403.
              disabled={isEditingSelf}
              options={roleOptions}
              // ⚠️ MỚI - hiện màu Tag (đúng màu Admin đã cấu hình ở /phan-quyen,
              // xem `roles.color`) ngay trên ô Select, không chỉ ở dropdown -
              // đồng bộ với cột "Chức vụ" ở bảng danh sách bên ngoài modal.
              optionRender={(option) => (
                <Tag color={(option.data as any).color} style={{ marginInlineEnd: 0 }}>
                  {option.label}
                </Tag>
              )}
              labelRender={(props) => {
                const opt = roleOptions.find(r => r.value === props.value);
                return (
                  <Tag color={opt?.color ?? resolveEntityColor(undefined)} style={{ marginInlineEnd: 0 }}>
                    {props.label ?? opt?.label ?? props.value}
                  </Tag>
                );
              }}
              // ⚠️ MỚI - đổi vai trò khỏi 'admin' -> tự tắt Switch "Root
              // Admin" đang ẩn đi (antd Form mặc định GIỮ NGUYÊN giá trị
              // field dù Form.Item của nó không render - preserve=true) và
              // xoá theo ô "Mật khẩu hiện tại" nếu đang hiện. Thiếu bước
              // này, payload vẫn có thể lỡ gửi `isRootAdmin: true` kèm role
              // khác 'admin' lên BE (BE sẽ từ chối đúng, nhưng trải nghiệm
              // khó hiểu vì Switch đã ẩn khỏi màn hình từ trước khi bấm Lưu).
              onChange={(value) => {
                if (String(value ?? '').toLowerCase() !== 'admin') {
                  form.setFieldsValue({ isRootAdmin: false, currentPassword: undefined });
                }
              }}
            />
          </Form.Item>

          <Form.Item name="departmentId" label="Phòng ban">
            <Select
              placeholder="Chọn phòng ban"
              allowClear
              options={departments.map((d: any) => ({ value: Number(d.id), label: d.name, color: resolveEntityColor(d.color) }))}
              optionRender={(option) => (
                <Tag color={(option.data as any).color} style={{ marginInlineEnd: 0 }}>
                  {option.label}
                </Tag>
              )}
              labelRender={(props) => {
                const dept = departments.find((d: any) => Number(d.id) === props.value);
                return (
                  <Tag color={resolveEntityColor(dept?.color)} style={{ marginInlineEnd: 0 }}>
                    {props.label ?? dept?.name ?? props.value}
                  </Tag>
                );
              }}
            />
          </Form.Item>

          {/* ⚠️ MỚI - Vị trí (Position), đối xứng Phòng ban ở trên. Tuỳ chọn
              (không bắt buộc), KHÔNG ràng buộc phải cùng phòng ban đã chọn ở
              trên - Position chỉ mang tính tổ chức/gợi ý hiển thị (xem JSDoc
              `positions.api.ts::Position.department`), không phải quan hệ
              cha-con bắt buộc. */}
          <Form.Item name="positionId" label="Vị trí">
            <Select
              placeholder="Chọn vị trí (không bắt buộc)"
              allowClear
              // ⚠️ FIX (antd 6.x deprecation warning: "'filterOption' is
              // deprecated" - Select.d.ts báo top-level `filterOption` prop
              // đã deprecated, phải gộp vào object `showSearch`). Đổi
              // `showSearch` từ boolean sang object kèm `filterOption`, cùng
              // pattern đã dùng ở nhiều Select khác trong app (vd
              // CustomerAssignmentsTab.tsx).
              showSearch={{
                filterOption: (input, option) =>
                  (option?.label as string).toLowerCase().includes(input.toLowerCase()),
              }}
              options={positions.map((p) => ({ value: p.id, label: p.name, color: resolveEntityColor(p.color) }))}
              optionRender={(option) => (
                <Tag color={(option.data as any).color} style={{ marginInlineEnd: 0 }}>
                  {option.label}
                </Tag>
              )}
              labelRender={(props) => {
                const pos = positions.find((p) => p.id === props.value);
                return (
                  <Tag color={resolveEntityColor(pos?.color)} style={{ marginInlineEnd: 0 }}>
                    {props.label ?? pos?.name ?? props.value}
                  </Tag>
                );
              }}
            />
          </Form.Item>

          {/* ⚠️ MỚI (migration AddLeaveApproverOverrideToUsers1781700000000) -
              ngoại lệ duyệt nghỉ phép, TÁCH BIỆT với Phòng ban/Vị trí ở trên.
              Chỉ ảnh hưởng module Nghỉ phép - không đụng phạm vi xem Khách
              hàng/Báo cáo/... của user này. Để trống = không có ngoại lệ,
              duyệt theo Manager của phòng ban như bình thường. */}
          <Form.Item
            name="leaveApproverId"
            label="Người duyệt nghỉ phép (ngoại lệ)"
            tooltip="Chỉ dùng khi user này cần 1 Manager cụ thể duyệt nghỉ phép dù không cùng (hoặc không có) phòng ban với Manager đó. Để trống = áp dụng rule phòng ban mặc định."
          >
            <Select
              placeholder="Không có ngoại lệ (mặc định theo phòng ban)"
              allowClear
              // ⚠️ FIX BUG THẬT (antd 6.x deprecation warning: "'filterOption'
              // is deprecated" - Select.d.ts(100,10) - top-level prop `filterOption`
              // đã bị deprecate, API mới gộp vào object `showSearch`). Trước
              // đây `showSearch` (boolean) + `filterOption` riêng (2 prop tách
              // rời) - đổi thành 1 object `showSearch={{ filterOption }}`,
              // cùng pattern đã sửa cho Select "Vị trí" ngay phía trên.
              showSearch={{
                filterOption: (input, option) =>
                  (option?.label as string).toLowerCase().includes(input.toLowerCase()),
              }}
              // ⚠️ MỚI - dropdown này trước đây CHỈ hiện `${name} (${email})` trơn,
              // thiếu hẳn Tag Vai trò/Phòng ban/Vị trí như MỌI dropdown chọn
              // nhân viên khác trong CHÍNH file này (xem cột "Phòng ban"/"Vị trí"
              // ở bảng, dòng 425/431 dùng đúng `resolveEntityColor`). `managerOptions`
              // (từ `/users/all`) đã JOIN sẵn role/department/position từ lâu -
              // chỉ optionRender chưa đọc tới, không cần sửa gì ở BE/hook.
              options={managerOptions
                .filter((m: any) => m.id !== editingUser?.id)
                .map((m: any) => ({ value: m.id, label: `${m.name} (${m.email})`, user: m }))}
              optionLabelProp="label"
              optionRender={(option) => {
                const m = (option.data as any).user;
                const tagStyle: React.CSSProperties = { fontSize: 10, lineHeight: '16px', padding: '0 4px', margin: 0 };
                return (
                  <Space size={4} align="center" wrap>
                    <span style={{ fontSize: 13 }}>{m.name} ({m.email})</span>
                    {m.role && <Tag style={tagStyle} color={getRoleColor(m.role)}>{roleMap.get(m.role) || m.role}</Tag>}
                    {m.department?.name && (
                      <Tag style={tagStyle} color={resolveEntityColor(m.department.color)}>{m.department.name}</Tag>
                    )}
                    {m.position?.name && (
                      <Tag style={tagStyle} color={resolveEntityColor(m.position.color)}>{m.position.name}</Tag>
                    )}
                  </Space>
                );
              }}
              popupMatchSelectWidth={false}
            />
          </Form.Item>

          {/* ⚠️ MỚI - đối xứng rào chắn BE (UsersService.update(): chặn
              `id === callerId && updateDto.isActive === false`) - ẩn hẳn
              Form.Item này khi đang sửa CHÍNH MÌNH, không chỉ disable, để
              không gây hiểu lầm "có thể bấm nhưng không tác dụng". Người
              dùng tự sửa hồ sơ của mình sẽ không thấy trường Trạng thái này
              nữa - muốn khoá/mở tài khoản của mình phải nhờ người khác. */}
          {!isEditingSelf && (
            <Form.Item
              name="isActive"
              label="Trạng thái"
              valuePropName="checked"
              initialValue={true}
            >
              <Switch checkedChildren="Hoạt động" unCheckedChildren="Khóa" />
            </Form.Item>
          )}

          {/* ⚠️ MỚI (isRootAdmin) - CHỈ hiện với Root Admin đang đăng nhập
              (xem `isRootAdminCaller`). Có thể có NHIỀU Root Admin - bật cờ
              này cho 1 nhân viên `role=admin` khác vẫn giữ nguyên Root Admin
              hiện tại. BE (UsersService) chặn: chỉ role=admin mới bật được,
              và không được tự gỡ Root Admin cuối cùng của hệ thống. */}
          {isRootAdminCaller && isTargetRoleAdmin && (
            <>
              <Form.Item
                name="isRootAdmin"
                label="Root Admin"
                valuePropName="checked"
                initialValue={false}
                tooltip={
                  isEditingSelf
                    ? 'Không thể tự thay đổi trạng thái Root Admin của chính mình - phải nhờ 1 Root Admin khác thực hiện.'
                    : 'Root Admin luôn giữ đủ quyền dù ma trận phân quyền của role Admin bị sửa/thu hồi thế nào đi nữa. Có thể có nhiều Root Admin. Chỉ Root Admin mới bật/tắt được cờ này, và không thể gỡ Root Admin cuối cùng của hệ thống.'
                }
              >
                {/* ⚠️ MỚI - disable tuyệt đối khi đang sửa chính tài khoản
                    đang đăng nhập (xem `isEditingSelf`) - BE cũng chặn cứng
                    hành động này (ForbiddenException), disable ở FE chỉ để
                    tránh gây khó hiểu (bấm được nhưng luôn báo lỗi). */}
                <Switch
                  checkedChildren="Root Admin"
                  unCheckedChildren="Admin thường"
                  disabled={isEditingSelf}
                />
              </Form.Item>

              {/* ⚠️ MỚI - chỉ hiện khi THỰC SỰ đổi trạng thái Root Admin so
                  với giá trị gốc của record đang sửa (xem
                  `isRootAdminChanged`) - khớp đúng điều kiện BE bắt buộc
                  `currentPassword` (UsersService.update()). Xác nhận lại
                  MẬT KHẨU CỦA CHÍNH ROOT ADMIN ĐANG THAO TÁC (không phải mật
                  khẩu của target). */}
              {isRootAdminChanged && (
                <Form.Item
                  name="currentPassword"
                  label="Mật khẩu hiện tại của bạn"
                  tooltip="Xác nhận lại mật khẩu của chính bạn (Root Admin đang thao tác) để cho phép thay đổi trạng thái Root Admin của tài khoản này."
                  rules={[
                    { required: true, message: 'Vui lòng nhập lại mật khẩu hiện tại của bạn để xác nhận' },
                  ]}
                >
                  <Input.Password placeholder="Nhập mật khẩu đăng nhập hiện tại của bạn" />
                </Form.Item>
              )}
            </>
          )}
        </Form>
      </Modal>

      {/* Modal Reset Pass */}
      <UserSessionsModal user={sessionsUser} onClose={() => setSessionsUser(null)} onChanged={fetchUsers} />

      <Modal
        title={`Đặt lại mật khẩu cho: ${editingUser?.name}`}
        open={isResetOpen}
        onCancel={() => setIsResetOpen(false)}
        onOk={() => resetForm.submit()}
        confirmLoading={resetSaving}
      >
        <Form form={resetForm} layout="vertical" onFinish={handleResetPassword}>
          <Form.Item name="newPassword" label="Mật khẩu mới" rules={passwordPolicyRules} extra={PASSWORD_POLICY_HINT}>
            <Input.Password placeholder="Nhập ít nhất 8 ký tự..." />
          </Form.Item>
          {/* P6: sau khi đặt lại, nhân viên bị buộc đổi mật khẩu ở lần đăng nhập kế tiếp. */}
          <PasswordExpiryField />
        </Form>
      </Modal>
    </Card>
  );
}