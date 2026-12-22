'use client';

import { passwordPolicyRules, PASSWORD_POLICY_HINT } from '@/lib/utils/password-policy';
import { useState, useEffect, useMemo, useRef } from 'react';
import { useSearchParams } from 'next/navigation';
import {
  Card,
  Table,
  Button,
  Space,
  App,
  Spin,
  Typography,
  Avatar,
  Descriptions,
  Divider,
  Drawer,
  Row,
  Col,
  Form,
  Input,
  Modal,
  Popconfirm,
  Select,
} from 'antd';
import { Tag } from '@/components/common/ThemedTag';
import {
  ReloadOutlined,
  MailOutlined, PhoneOutlined, ApartmentOutlined, ClockCircleOutlined,
  CalendarOutlined, UserOutlined, EyeOutlined, IdcardOutlined,
  LinkOutlined, CrownOutlined, TeamOutlined, ArrowRightOutlined,
  EditOutlined, SaveOutlined, CloseOutlined, LockOutlined, DeleteOutlined, SearchOutlined,
} from '@ant-design/icons';
import Link from 'next/link';
import dayjs from 'dayjs';

import { useAuthStore } from '@/lib/stores/auth.store';
import { useQueryClient } from '@tanstack/react-query';
import { invalidateUserLists } from '@/lib/hooks/useUsers';
import { usersApi, UserDetail } from '@/lib/api/users.api';
import { fetchMeCached, ME_MAX_AGE_MS } from '@/lib/hooks/useMe';
import { useManagedByMe, useAllLinkGroups } from '@/lib/hooks/useLinkGroups';
import { useMyPermissions } from '@/lib/hooks/useMyPermissions';
import { SimpleList } from '@/components/common/SimpleList';
import { AvatarUpload } from '@/components/common/AvatarUpload';
import { useRoleColorMap, useRoleColors } from '@/lib/hooks/useRoleColorMap';
import { resolveEntityColor } from '@/lib/utils/entityColor';
import { MySessionsSection } from '@/components/sessions/MySessionsSection';
import { UserSessionsSection } from '@/components/sessions/UserSessionsSection';
import { themeBg } from '@/lib/user-settings/themed-colors';

const { Text, Title } = Typography;

const ROLE_LABEL: Record<string, string> = {
  admin: 'Admin', manager: 'Manager', assistant: 'Assistant', employee: 'Employee',
};

interface ManagedGroupRow {
  groupId: number;
  groupName: string;
  url?: string;
  categoryName?: string;
  categoryColor?: string;
  isPrimary: boolean;
}

// ── Danh sách nhóm (Fanpage/Group) mà 1 user đang là Quản lý chính/phụ ──────
// ⚠️ Đã bỏ hẳn Form.List chỉnh sửa thủ công (nhập tay URL) - dữ liệu này giờ
// HOÀN TOÀN tự động, lấy từ `LinkGroup.primaryManagerId` +
// `LinkGroupSecondaryManager` (xem GET /link-groups/managed-by-me). Muốn
// đổi ai quản lý nhóm nào -> vào trang "Nhóm tôi quản lý" (hoặc trang Admin
// "Quản lý nhóm liên kết" nếu là gán cho người khác), KHÔNG sửa trực tiếp ở
// đây nữa - tránh 2 nơi cùng sửa 1 dữ liệu dễ lệch nhau.
function ManagedGroupsSection({ groups }: { groups: ManagedGroupRow[] }) {
  return (
    <SimpleList
      dataSource={groups}
      rowKey={(g) => g.groupId}
      emptyText="Chưa được gán làm Quản lý chính/phụ của nhóm nào"
      renderMeta={(g) => ({
        avatar: (
          <Avatar
            icon={g.isPrimary ? <CrownOutlined /> : <TeamOutlined />}
            style={{ backgroundColor: g.isPrimary ? '#faad14' : '#1677ff' }}
          />
        ),
        title: (
          <Space wrap>
            <Text strong>{g.groupName}</Text>
            {g.categoryName && <Tag color={g.categoryColor}>{g.categoryName}</Tag>}
            {g.isPrimary ? (
              <Tag color="gold">Quản lý chính</Tag>
            ) : (
              <Tag color="blue">Quản lý phụ</Tag>
            )}
          </Space>
        ),
        description: g.url ? (
          <a href={g.url} target="_blank" rel="noopener noreferrer">
            <LinkOutlined /> {g.url}
          </a>
        ) : undefined,
      })}
    />
  );
}

// ── Trang Profile kiểu "cổng thông tin" cho 1 user ──────────────────────────
function ProfilePortal({ userId, onDeleted }: { userId: number; onDeleted?: () => void }) {
  const { message, modal } = App.useApp();
  const { user: currentUser } = useAuthStore();
  const queryClient = useQueryClient();
  const { can } = useMyPermissions();
  const { getRoleColor } = useRoleColorMap();
  const [loadingDetail, setLoadingDetail] = useState(true);
  const [detail, setDetail] = useState<UserDetail | null>(null);

  // ── Chỉnh sửa thông tin (tên/SĐT/Email) - giống mode Xem/Sửa ở trang
  // Nhân viên (SKILL_NEXTJS_FRONTEND.md mục "Customer Detail Modal") ──────
  const [isEditing, setIsEditing] = useState(false);
  const [savingInfo, setSavingInfo] = useState(false);
  const [infoForm] = Form.useForm();

  // ── Đổi mật khẩu (modal riêng) ───────────────────────────────────────────
  const [pwdModalOpen, setPwdModalOpen] = useState(false);
  const [savingPwd, setSavingPwd] = useState(false);
  const [pwdForm] = Form.useForm();

  const [deleting, setDeleting] = useState(false);

  // GET /link-groups/managed-by-me: admin trả TOÀN BỘ nhóm trong hệ thống
  // (không chỉ của admin) -> phải tự lọc ở client theo đúng userId đang xem
  // (áp dụng luôn cho cả trường hợp tự xem mình - vô hại vì lúc đó mọi dòng
  // trả về vốn đã thuộc về mình sẵn). Giống hệt cách /nhom-toi-quan-ly làm.
  // Tắt quyền `link_groups.my_managed` (và không có `link_groups.view`) => không gọi 2 API này, mục Nhóm phụ trách để trống.
  const canSeeManagedGroups = can('link_groups.my_managed') || can('link_groups.view');
  const { groups: managedGroups, isLoading: loadingManaged, refetch: refetchManaged } = useManagedByMe(canSeeManagedGroups);
  const { groups: allGroups, isLoading: loadingAllGroups } = useAllLinkGroups(canSeeManagedGroups);

  const isSelf = currentUser?.id === userId;

  // [AGENT] OLD CODE (giữ để rollback): const fetchDetail = async () => { ... isSelf ? await usersApi.getMe() : ... }
  // NEW (Plan CPU Mục 4): xem chính mình -> dùng cache chung `['users','me']`. `force=true` (mặc định, dùng SAU khi vừa
  // sửa hồ sơ/email/avatar) luôn gọi API và ghi lại cache; chỉ lần tải đầu khi mở trang (force=false) mới dùng cache ≤ 60s.
  // FIX (bấm nhanh 2 nhân viên): chỉ nhận kết quả của lần tải MỚI NHẤT. Trước đây bấm A rồi bấm B ngay, nếu
  // GET /users/A về SAU GET /users/B thì khung bên phải hiện hồ sơ A trong khi `userId` đã là B -> nút "Xoá" xác
  // nhận tên A nhưng thực tế xoá B.
  const fetchSeqRef = useRef(0);
  const fetchDetail = async (force = true) => {
    const seq = ++fetchSeqRef.current;
    setLoadingDetail(true);
    try {
      const res = isSelf
        ? await fetchMeCached(queryClient, force ? 0 : ME_MAX_AGE_MS) // [AGENT] OLD: 60 * 60 * 1000 (có thể giữ URL avatar đã hết hạn); role/phòng ban đổi đã có permSig invalidate ME_KEY
        : await usersApi.getUserDetail(userId);
      if (seq !== fetchSeqRef.current) return;
      setDetail(res);
    } catch (err) {
      if (seq !== fetchSeqRef.current) return;
      console.error(err);
      message.error('Lấy thông tin cá nhân thất bại');
    } finally {
      if (seq === fetchSeqRef.current) setLoadingDetail(false);
    }
  };

  useEffect(() => {
    fetchDetail(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [userId]);

  const groupRows: ManagedGroupRow[] = useMemo(() => {
    const detailById = new Map(allGroups.map((g) => [g.id, g]));
    return managedGroups
      .filter(
        (mg) =>
          mg.primaryManager?.id === userId ||
          mg.secondaryManagers.some((m) => m.id === userId),
      )
      .map((mg) => {
        const groupDetail = detailById.get(mg.groupId);
        return {
          groupId: mg.groupId,
          groupName: mg.groupName,
          url: groupDetail?.url,
          categoryName: groupDetail?.category?.name,
          categoryColor: groupDetail?.category?.color,
          isPrimary: mg.primaryManager?.id === userId,
        };
      });
  }, [managedGroups, allGroups, userId]);

  const loadingGroups = loadingManaged || loadingAllGroups;

  const canEditInfo = isSelf && can('profile.edit_info');
  const canEditEmail = isSelf && can('profile.edit_email');
  const canChangePassword = isSelf && can('profile.change_password');
  const canDelete = !isSelf && can('users.delete');

  const startEditing = () => {
    if (!detail) return;
    infoForm.setFieldsValue({
      name: detail.name,
      phone: detail.phone,
      email: detail.email,
    });
    setIsEditing(true);
  };

  const cancelEditing = () => {
    setIsEditing(false);
    infoForm.resetFields();
  };

  const handleSaveInfo = async () => {
    if (!detail) return;
    try {
      const values = await infoForm.validateFields();
      setSavingInfo(true);

      if (canEditInfo) {
        await usersApi.updateOwnProfile({ name: values.name, phone: values.phone });
      }

      // Đổi Email đi qua endpoint riêng (permission riêng, cần mật khẩu hiện
      // tại) - chỉ gọi nếu thực sự có thay đổi và có quyền, tránh bắt nhập
      // mật khẩu khi người dùng không đổi gì ở Email.
      if (canEditEmail && values.email && values.email !== detail.email) {
        Modal.confirm({
          title: 'Xác nhận đổi Email',
          content: (
            <Form layout="vertical" onFinish={async (v) => {
              try {
                await usersApi.updateOwnEmail({ email: values.email, currentPassword: v.currentPassword });
                message.success('Đã đổi Email thành công');
                Modal.destroyAll();
                setIsEditing(false);
                fetchDetail();
              } catch (err: any) {
                message.error(err?.response?.data?.message || 'Đổi Email thất bại');
              }
            }}>
              <Form.Item name="currentPassword" label="Nhập mật khẩu hiện tại để xác nhận" rules={[{ required: true }]}>
                <Input.Password autoFocus />
              </Form.Item>
            </Form>
          ),
          footer: null,
          closable: true,
        });
      } else {
        message.success('Đã lưu thay đổi');
        setIsEditing(false);
        fetchDetail();
      }
    } catch (err: any) {
      if (err?.errorFields) return; // lỗi validate form, đã hiện sẵn dưới field
      message.error(err?.response?.data?.message || 'Lưu thất bại');
    } finally {
      setSavingInfo(false);
    }
  };

  const handleChangePassword = async () => {
    try {
      const values = await pwdForm.validateFields();
      setSavingPwd(true);
      const res = await usersApi.changeOwnPassword(values);
      message.success(res.message || 'Đã đổi mật khẩu thành công');
      setPwdModalOpen(false);
      pwdForm.resetFields();
    } catch (err: any) {
      if (err?.errorFields) return;
      message.error(err?.response?.data?.message || 'Đổi mật khẩu thất bại');
    } finally {
      setSavingPwd(false);
    }
  };

  const handleSoftDelete = () => {
    if (!detail) return;
    modal.confirm({
      title: `Xoá tài khoản "${detail.name}"?`,
      content: 'Tài khoản sẽ được chuyển vào thùng rác, dữ liệu vẫn giữ nguyên và có thể khôi phục. Người này sẽ không đăng nhập được nữa ngay lập tức.',
      okText: 'Xoá (chuyển vào thùng rác)',
      okButtonProps: { danger: true },
      cancelText: 'Huỷ',
      onOk: async () => {
        setDeleting(true);
        try {
          await usersApi.softDeleteUser(userId);
          message.success('Đã chuyển tài khoản vào thùng rác');
          invalidateUserLists(queryClient); // 9C
          onDeleted?.();
        } catch (err: any) {
          message.error(err?.response?.data?.message || 'Xoá thất bại');
        } finally {
          setDeleting(false);
        }
      },
    });
  };

  if (loadingDetail || !detail) {
    return (
      <div className="flex justify-center items-center my-10 py-10">
        <Spin size="large" />
      </div>
    );
  }

  return (
    <div>
      {/* ── Header: Avatar + tên + tags + hành động ── */}
      <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 16, marginBottom: 20, flexWrap: 'wrap' }}>
        <div style={{ display: 'flex', alignItems: 'center', gap: 16 }}>
          <AvatarUpload
            avatarUrl={detail.avatarUrl}
            avatarKey={detail.avatarKey}
            name={detail.name}
            size={72}
            editable={isSelf && can('profile.edit_avatar')}
            isSelf={isSelf}
            onUpdated={() => fetchDetail()}
          />
          <div>
            <Title level={4} style={{ margin: 0 }}>{detail.name}</Title>
            <Space style={{ marginTop: 6 }}>
              <Tag color={getRoleColor(detail.role)}>
                {(ROLE_LABEL[detail.role] ?? detail.role)?.toUpperCase()}
              </Tag>
              <Tag color={detail.isActive ? 'green' : 'red'}>
                {detail.isActive ? 'Đang hoạt động' : 'Bị khóa'}
              </Tag>
            </Space>
          </div>
        </div>

        <Space>
          {!isEditing && (canEditInfo || canEditEmail) && (
            <Button icon={<EditOutlined />} onClick={startEditing}>
              Chỉnh sửa
            </Button>
          )}
          {canChangePassword && (
            <Button icon={<LockOutlined />} onClick={() => setPwdModalOpen(true)}>
              Đổi mật khẩu
            </Button>
          )}
          {canDelete && (
            <Button danger icon={<DeleteOutlined />} loading={deleting} onClick={handleSoftDelete}>
              Xoá tài khoản
            </Button>
          )}
        </Space>
      </div>

      {/* ── Thông tin cá nhân ── */}
      {isEditing ? (
        <Form form={infoForm} layout="vertical">
          <Row gutter={16}>
            <Col xs={24} md={12}>
              <Form.Item
                name="name"
                label="Họ và tên"
                rules={[{ required: true, message: 'Vui lòng nhập họ tên' }, { min: 2, message: 'Tên phải có ít nhất 2 ký tự' }]}
              >
                <Input disabled={!canEditInfo} prefix={<UserOutlined />} />
              </Form.Item>
            </Col>
            <Col xs={24} md={12}>
              <Form.Item
                name="phone"
                label="Số điện thoại"
                rules={[{ pattern: /^(09|08|07|03|05)[0-9]{8}$/, message: 'Số điện thoại không hợp lệ' }]}
              >
                <Input disabled={!canEditInfo} prefix={<PhoneOutlined />} />
              </Form.Item>
            </Col>
            <Col xs={24} md={12}>
              <Form.Item
                name="email"
                label={canEditEmail ? 'Email' : 'Email (không có quyền sửa)'}
                rules={[{ required: true, type: 'email', message: 'Email không hợp lệ' }]}
              >
                <Input disabled={!canEditEmail} prefix={<MailOutlined />} />
              </Form.Item>
            </Col>
          </Row>
          <Space>
            <Button type="primary" icon={<SaveOutlined />} loading={savingInfo} onClick={handleSaveInfo}>
              Lưu
            </Button>
            <Button icon={<CloseOutlined />} onClick={cancelEditing}>
              Huỷ
            </Button>
          </Space>
        </Form>
      ) : (
          <Descriptions
            bordered
            column={{ xs: 1, sm: 1, md: 2 }}
            size="middle"
          >
            <Descriptions.Item label={<><MailOutlined /> Email</>}>
              {detail.email}
            </Descriptions.Item>
            <Descriptions.Item label={<><PhoneOutlined /> Số điện thoại</>}>
              {detail.phone || <Text type="secondary">Chưa cập nhật</Text>}
            </Descriptions.Item>
            <Descriptions.Item label={<><ApartmentOutlined /> Phòng ban</>}>
              {detail.department?.name || <Text type="secondary">Chưa có phòng ban</Text>}
            </Descriptions.Item>
            {/* ⚠️ MỚI - Vị trí (Position), đối xứng Phòng ban ở trên. Chỉ
                HIỂN THỊ (read-only) - không cho tự sửa, đúng thiết kế BE
                (`UpdateOwnProfileDto` cố tình KHÔNG có `positionId`, giống
                `departmentId`/`role` - các trường quản trị này chỉ Admin/
                Assistant/Manager sửa được qua trang "/users"). */}
            <Descriptions.Item label={<><IdcardOutlined /> Vị trí</>}>
              {detail.position?.name || <Text type="secondary">Chưa có vị trí</Text>}
            </Descriptions.Item>
            <Descriptions.Item label={<><CalendarOutlined /> Ngày tham gia</>}>
              {dayjs(detail.createdAt).format('DD/MM/YYYY')}
            </Descriptions.Item>
            <Descriptions.Item label={<><ClockCircleOutlined /> Đăng nhập gần nhất</>}>
              {detail.lastLoginAt
                ? dayjs(detail.lastLoginAt).format('DD/MM/YYYY HH:mm')
                : <Text type="secondary">Chưa đăng nhập</Text>}
            </Descriptions.Item>
            <Descriptions.Item label={<><UserOutlined /> Phép năm còn lại</>}>
              {detail.annualLeaveBalance} / {detail.annualLeaveTotal} ngày (năm {detail.leaveYear})
            </Descriptions.Item>
            <Descriptions.Item label="Phép bù tích lũy" span="filled">
              {detail.compensatoryLeaveBalance} ngày
            </Descriptions.Item>
          </Descriptions>
      )}

      {/* ── Modal đổi mật khẩu ── */}
      <Modal
        title="Đổi mật khẩu"
        open={pwdModalOpen}
        onCancel={() => { setPwdModalOpen(false); pwdForm.resetFields(); }}
        onOk={handleChangePassword}
        confirmLoading={savingPwd}
        okText="Đổi mật khẩu"
        cancelText="Huỷ"
        destroyOnHidden
      >
        <Form form={pwdForm} layout="vertical">
          <Form.Item name="currentPassword" label="Mật khẩu hiện tại" rules={[{ required: true, message: 'Vui lòng nhập mật khẩu hiện tại' }]}>
            <Input.Password autoFocus />
          </Form.Item>
          <Form.Item name="newPassword" label="Mật khẩu mới" rules={passwordPolicyRules} extra={PASSWORD_POLICY_HINT}>
            <Input.Password />
          </Form.Item>
          <Form.Item
            name="confirmNewPassword"
            label="Nhập lại mật khẩu mới"
            dependencies={['newPassword']}
            rules={[
              { required: true, message: 'Vui lòng nhập lại mật khẩu mới' },
              ({ getFieldValue }) => ({
                validator(_, value) {
                  if (!value || getFieldValue('newPassword') === value) return Promise.resolve();
                  return Promise.reject(new Error('Mật khẩu nhập lại không khớp'));
                },
              }),
            ]}
          >
            <Input.Password />
          </Form.Item>
        </Form>
      </Modal>


      {/* PLAN P5: chỉ ở hồ sơ CỦA MÌNH - admin xem hồ sơ người khác dùng nút "Thiết bị" ở trang Nhân viên. */}
      {isSelf && (
        <>
          <Divider titlePlacement="left" style={{ marginTop: 32 }}>
            Thiết bị đang đăng nhập
          </Divider>
          <MySessionsSection />
        </>
      )}

      {/* Xem hồ sơ NGƯỜI KHÁC: cần `users.sessions`; ẩn nếu mục tiêu là role admin mà mình không phải admin (BE sẽ 403 - cùng quy tắc nút "Thiết bị" ở trang Nhân viên). */}
      {!isSelf && detail && can('users.sessions') && (detail.role !== 'admin' || currentUser?.role === 'admin') && (
        <>
          <Divider titlePlacement="left" style={{ marginTop: 32 }}>
            Thiết bị đang đăng nhập
          </Divider>
          <UserSessionsSection userId={userId} userName={detail.name} />
        </>
      )}

      <Divider titlePlacement="left" style={{ marginTop: 32 }}>
        <Space>
          Fanpage / Group đang quản lý
        </Space>
      </Divider>

      <div style={{ display: 'flex', justifyContent: 'flex-end', marginBottom: 8 }}>
        <Space>
          <Button size="small" icon={<ReloadOutlined />} onClick={() => refetchManaged()}>
            Tải lại
          </Button>
          {isSelf && (
            <Link href="/nhom-toi-quan-ly">
              <Button size="small" type="link" icon={<ArrowRightOutlined />}>
                Quản lý Quản lý phụ tại &quot;Nhóm tôi quản lý&quot;
              </Button>
            </Link>
          )}
        </Space>
      </div>

      {loadingGroups ? (
        <div className="flex justify-center items-center my-6 py-6">
          <Spin />
        </div>
      ) : (
        <ManagedGroupsSection groups={groupRows} />
      )}
    </div>
  );
}

// ── Chế độ xem nhiều người: danh sách nhân viên (trái) + Profile chi tiết (phải) ──
// Hiện ra cho bất kỳ role nào có permission `users.view` (Admin/Assistant/
// Manager theo mặc định - xem migration RBAC), KHÔNG còn hardcode "chỉ
// Admin" như trước. Danh sách trả về đã tự lọc đúng phạm vi (department cho
// Manager) ở BE, xem fetchUsers() bên dưới.
function AdminProfileManager() {
  const { message } = App.useApp();
  const { user: currentUser } = useAuthStore();
  const { getRoleColor } = useRoleColorMap();
  // ⚠️ MỚI - đồng bộ Tag màu cho dropdown "Chức vụ" (trước đây dùng
  // `ROLE_LABEL` tĩnh, chỉ 4 role hệ thống, label trơn không màu - khác
  // pattern `useRoleColors()` đã dùng ở users/page.tsx, nhom-toi-quan-ly...).
  const { roleColors } = useRoleColors();
  const searchParams = useSearchParams();
  const initialUserId = searchParams.get('userId') ? Number(searchParams.get('userId')) : null;
  
  const [users, setUsers] = useState<any[]>([]);
  const [loading, setLoading] = useState(false);
  const [isMobile, setIsMobile] = useState(false);
  const [selectedUserId, setSelectedUserId] = useState<number | null>(initialUserId);
  const [drawerOpen, setDrawerOpen] = useState(false);
  // Filter nhẹ (client-side, danh sách tối đa 100 bản ghi/lần tải) - chỉ
  // hiện khi trang này render (tức đang xem Profile của >=2 người, xem
  // comment ở `can('users.view')` tại entry point bên dưới).
  const [searchText, setSearchText] = useState('');
  const [filterDeptId, setFilterDeptId] = useState<string | null>(null);
  const [filterRole, setFilterRole] = useState<string | null>(null);

  useEffect(() => {
    const check = () => setIsMobile(window.innerWidth < 768);
    check();
    window.addEventListener('resize', check);
    return () => window.removeEventListener('resize', check);
  }, []);

  // Update selectedUserId if URL changes
  useEffect(() => {
    const uid = searchParams.get('userId');
    if (uid) {
        setSelectedUserId(Number(uid));
    }
  }, [searchParams]);

  const fetchUsers = async () => {
    setLoading(true);
    try {
      // ⚠️ FIX BUG THẬT: trước đây dùng usersApi.getUsersList() -> GET
      // /users/all - endpoint này CỐ TÌNH không áp filter phạm vi (dùng cho
      // dropdown chọn nhân viên ở khắp nơi), nên Manager xem "Quản lý
      // Profile nhân viên" sẽ thấy TOÀN BỘ nhân viên công ty, không chỉ
      // phòng ban mình quản lý - bấm vào người ngoài phạm vi sẽ bị BE chặn
      // 403 ở bước sau (GET /users/:id yêu cầu users.view có scope đúng).
      // Đổi sang usersApi.getUsers() -> GET /users (đã áp
      // UsersAccessHelper.applyViewFilter() ở BE) - danh sách hiện ra khớp
      // 100% phạm vi thật, không còn trường hợp click vào rồi mới báo lỗi.
      const res = await usersApi.getUsers({ limit: 100 });
      setUsers(res?.data || []);
      // Desktop: mặc định chọn sẵn chính người đang đăng nhập
      if (!isMobile && !selectedUserId && currentUser) {
        setSelectedUserId(currentUser.id);
      }
    } catch (err) {
      console.error(err);
      message.error('Lấy danh sách nhân viên thất bại');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchUsers();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSelectUser = (id: number) => {
    setSelectedUserId(id);
    if (isMobile) setDrawerOpen(true);
  };

  // Sau khi xoá mềm 1 tài khoản từ Profile chi tiết - tải lại danh sách (để
  // biến mất khỏi bảng, vì `usersApi.getUsers()` tự loại user đã xoá mềm) và
  // bỏ chọn để không còn hiện Profile của người vừa xoá.
  const handleUserDeleted = () => {
    setSelectedUserId(null);
    setDrawerOpen(false);
    fetchUsers();
  };

  // Options suy từ chính danh sách đã tải - đủ dùng cho 1 dropdown lọc nhẹ,
  // không cần gọi thêm API /departments riêng.
  const deptOptions = useMemo(() => {
    const map = new Map<string, { name: string; color?: string }>();
    users.forEach((u) => { if (u.department) map.set(String(u.department.id), { name: u.department.name, color: u.department.color }); });
    return Array.from(map, ([value, info]) => ({
      value,
      label: <Tag color={resolveEntityColor(info.color)} style={{ marginInlineEnd: 0 }}>{info.name}</Tag>,
    }));
  }, [users]);

  // ⚠️ MỚI - đồng bộ Tag màu thật (roles.color do Admin cấu hình ở
  // /phan-quyen) cho dropdown "Chức vụ", thay vì text trơn từ `ROLE_LABEL`.
  const roleFilterOptions = useMemo(
    () => (roleColors || []).map((r) => ({
      value: r.code,
      label: <Tag color={resolveEntityColor(r.color)} style={{ marginInlineEnd: 0 }}>{r.name}</Tag>,
    })),
    [roleColors],
  );

  const filteredUsers = useMemo(() => {
    return users.filter((u) => {
      if (filterDeptId && String(u.department?.id) !== filterDeptId) return false;
      if (filterRole && u.role !== filterRole) return false;
      if (searchText.trim()) {
        const q = searchText.trim().toLowerCase();
        if (!(u.name?.toLowerCase().includes(q) || u.email?.toLowerCase().includes(q))) return false;
      }
      return true;
    });
  }, [users, filterDeptId, filterRole, searchText]);

  // Danh sách bên trái (desktop) chỉ rộng ~400px: trước đây nhồi 7 cột (ID, Họ tên, Email, Chức vụ, Phòng ban, Vị trí)
  // -> email dài chiếm 500px, cột Họ tên còn ~70px (tên gãy từng chữ), phải cuộn ngang. Gộp email + phòng ban · vị trí
  // xuống dưới tên; chi tiết đầy đủ xem ở khung "Profile chi tiết" bên phải.
  const columns: any[] = [
    { title: 'ID', dataIndex: 'id', key: 'id', width: 52 },
    {
      title: 'Nhân viên',
      key: 'name',
      render: (_: unknown, r: any) => (
        <div style={{ minWidth: 0 }}>
          <div style={{ fontWeight: 500, overflowWrap: 'anywhere' }}>{r.name}</div>
          <Text type="secondary" ellipsis={{ tooltip: r.email }} style={{ fontSize: 12, display: 'block' }}>
            {r.email}
          </Text>
          <Text type="secondary" style={{ fontSize: 12, overflowWrap: 'anywhere' }}>
            {[r.department?.name, r.position?.name].filter(Boolean).join(' · ') || '—'}
          </Text>
        </div>
      ),
    },
    {
      title: 'Chức vụ',
      dataIndex: 'role',
      width: 104,
      render: (role: string) => (
        <Tag color={getRoleColor(role)}>{role?.toUpperCase()}</Tag>
      ),
    },
  ];

  if (isMobile) {
    return (
      <Card
        title="Quản lý Profile nhân viên"
        extra={
          <Button icon={<ReloadOutlined />} onClick={fetchUsers} loading={loading} size="small" />
        }
      >
        <Row gutter={[8, 8]} style={{ marginBottom: 12 }}>
          <Col span={24}>
            <Input
              allowClear
              placeholder="Tìm theo tên, email..."
              prefix={<SearchOutlined />}
              value={searchText}
              onChange={(e) => setSearchText(e.target.value)}
            />
          </Col>
          <Col span={12}>
            <Select
              allowClear
              placeholder="Phòng ban"
              style={{ width: '100%' }}
              value={filterDeptId}
              onChange={(v) => setFilterDeptId(v ?? null)}
              options={deptOptions}
            />
          </Col>
          <Col span={12}>
            <Select
              allowClear
              placeholder="Chức vụ"
              style={{ width: '100%' }}
              value={filterRole}
              onChange={(v) => setFilterRole(v ?? null)}
              options={roleFilterOptions}
            />
          </Col>
        </Row>
        {loading && users.length === 0 ? (
          <div className="flex justify-center items-center my-10 py-10">
            <Spin size="large" />
          </div>
        ) : (
            filteredUsers.map((u) => (
            <Card
              key={u.id}
              size="small"
              style={{ marginBottom: 10, cursor: 'pointer' }}
              onClick={() => handleSelectUser(u.id)}
            >
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
                <div>
                  <div style={{ fontWeight: 600 }}>{u.name}</div>
                  <Text style={{ fontSize: 12, color: '#8c8c8c' }}>{u.email}</Text>
                  <div style={{ marginTop: 4 }}>
                    <Tag color={getRoleColor(u.role)}>{u.role?.toUpperCase()}</Tag>
                  </div>
                </div>
                <EyeOutlined style={{ fontSize: 16, color: '#8c8c8c' }} />
              </div>
            </Card>
          ))
        )}

        <Drawer
          title="Profile nhân viên"
          placement="right"
          size="100%"
          open={drawerOpen}
          onClose={() => setDrawerOpen(false)}
          destroyOnHidden
        >
          {/* key: đổi người xem -> dựng lại ProfilePortal (bỏ state sửa/hồ sơ của người trước). */}
          {selectedUserId && <ProfilePortal key={selectedUserId} userId={selectedUserId} />}
        </Drawer>
      </Card>
    );
  }

  return (
    <Row gutter={16}>
      <Col span={9}>
        <Card
          title="Danh sách nhân viên"
          extra={
            <Button icon={<ReloadOutlined />} onClick={fetchUsers} loading={loading} size="small" />
          }
          styles={{ body: { padding: 0 } }}
        >
          <div style={{ padding: 12 }}>
            <Row gutter={[8, 8]}>
              <Col span={24}>
                <Input
                  allowClear
                  placeholder="Tìm theo tên, email..."
                  prefix={<SearchOutlined />}
                  value={searchText}
                  onChange={(e) => setSearchText(e.target.value)}
                />
              </Col>
              <Col span={12}>
                <Select
                  allowClear
                  placeholder="Phòng ban"
                  style={{ width: '100%' }}
                  value={filterDeptId}
                  onChange={(v) => setFilterDeptId(v ?? null)}
                  options={deptOptions}
                />
              </Col>
              <Col span={12}>
                <Select
                  allowClear
                  placeholder="Chức vụ"
                  style={{ width: '100%' }}
                  value={filterRole}
                  onChange={(v) => setFilterRole(v ?? null)}
                  options={roleFilterOptions}
                />
              </Col>
            </Row>
          </div>
          <Table
            tableLayout="fixed"
            columns={columns.concat([
              {
                title: '',
                key: 'action',
                width: 48,
                render: (_: any, record: any) => (
                  <Button
                    type={selectedUserId === record.id ? 'primary' : 'default'}
                    size="small"
                    icon={<EyeOutlined />}
                    onClick={() => handleSelectUser(record.id)}
                  />
                ),
              },
            ])}
            dataSource={filteredUsers}
            rowKey="id"
            loading={loading}
            size="small"
            pagination={{ pageSize: 10 }}
            onRow={(record) => ({
              onClick: () => handleSelectUser(record.id),
              style: {
                cursor: 'pointer',
                background: selectedUserId === record.id ? themeBg('#e6f4ff') : undefined,
              },
            })}
          />
        </Card>
      </Col>
      <Col span={15}>
        <Card title="Profile chi tiết">
          {selectedUserId ? (
            <ProfilePortal key={selectedUserId} userId={selectedUserId} />
          ) : (
            <Text type="secondary">Chọn 1 nhân viên bên trái để xem Profile</Text>
          )}
        </Card>
      </Col>
    </Row>
  );
}

// ── Entry point ──────────────────────────────────────────────────────────────
export default function ProfilePage() {
  const { user } = useAuthStore();
  const { can, isLoading: loadingPermissions } = useMyPermissions();

  if (!user) return null;

  // ⚠️ FIX BUG THẬT (đúng câu hỏi rà soát): trước đây gate cứng
  // `user.role === 'admin'` - Manager/Assistant dù BE đã cấp quyền
  // `users.view` (xem GET /users/:id ở users.controller.ts) vẫn bị rớt
  // xuống nhánh "chỉ xem profile của chính mình", không dùng được tính năng
  // họ thực sự có quyền. Đợi permission tải xong trước khi quyết định (an
  // toàn: "chưa biết thì coi như chưa có quyền", tránh nhấp nháy UI).
  if (loadingPermissions) {
    return (
      <div className="flex justify-center items-center my-10 py-10">
        <Spin size="large" />
      </div>
    );
  }

  if (can('users.view')) {
    return <AdminProfileManager />;
  }

  return (
    <Card title="Profile của tôi">
      <ProfilePortal userId={user.id} />
    </Card>
  );
}