'use client';

import { useState, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button, Space, App, Modal, Typography, Spin } from 'antd';
import { Tag } from '@/components/common/ThemedTag';
import { UndoOutlined, DeleteOutlined, ExclamationCircleOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { usersApi, TrashedUser } from '@/lib/api/users.api';
import { invalidateUserLists } from '@/lib/hooks/useUsers';
import { getApiErrorMessage } from '@/lib/utils/error-message.util';
import { useRoleColorMap, useRoleColors } from '@/lib/hooks/useRoleColorMap';
import { usePositions } from '@/lib/hooks/usePositions';
import { useMyPermissions } from '@/lib/hooks/useMyPermissions';
import { resolveEntityColor } from '@/lib/utils/entityColor';
import { ListFilterBar } from '@/components/common/ListFilterBar';
import { ResponsiveTable } from '@/components/common/ResponsiveTable';
import { scrollXOf } from '@/lib/utils/table-scroll';
import { UserLoginIpCell } from '@/components/security/UserLoginIpCell';

const { Text, Paragraph } = Typography;

interface Props {
  onCountChange?: (count: number) => void;
  onRestored?: () => void;
}

// ── Tab "Đã xoá" (thùng rác nhân viên) - GET /users/trash, gate bằng
// `users.delete` (đúng permission dùng cho soft-delete/hard-delete, xem
// UsersController). Khôi phục = xoá cứng là 2 hành động tách biệt, đúng
// yêu cầu chủ dự án "xoá mềm trước, xoá cứng là bước confirm riêng sau" -
// không gộp chung 1 nút để tránh bấm nhầm xoá vĩnh viễn.
export const TrashTab = ({ onCountChange, onRestored }: Props) => {
  const { message, modal } = App.useApp();
  const queryClient = useQueryClient();
  const { getRoleColor } = useRoleColorMap();
  const { roleColors } = useRoleColors();
  // ⚠️ MỚI - đối xứng PendingApprovalsTab, đáp ứng yêu cầu bổ sung dropdown
  // "Vị trí" cho thùng rác nhân viên (cột bảng đã hiện `record.position`
  // sẵn - chỉ chưa có lọc theo Vị trí).
  const { positions } = usePositions();
  // Xoá vĩnh viễn cần quyền RIÊNG `users.hard_delete` (tách khỏi `users.delete`) - ẩn nút nếu thiếu, không để bấm rồi 403.
  const { can } = useMyPermissions();
  const canHardDelete = can('users.hard_delete');

  const [restoring, setRestoring] = useState<TrashedUser | null>(null);
  const [restoreSubmitting, setRestoreSubmitting] = useState(false);
  const [hardDeleting, setHardDeleting] = useState<TrashedUser | null>(null);
  const [hardDeleteSubmitting, setHardDeleteSubmitting] = useState(false);

  const { data: trashedUsers = [], isLoading } = useQuery({
    queryKey: ['users-trash'],
    queryFn: async () => {
      const data = await usersApi.getTrash();
      onCountChange?.(data.length);
      return data;
    },
  });

  // Search/filter CLIENT-SIDE - thùng rác nhân viên luôn BOUNDED (không có
  // BE pagination), giống pattern đã dùng ở trash-can (customer) và
  // PendingApprovalsTab bên cạnh.
  const [search, setSearch] = useState('');
  const [filterRole, setFilterRole] = useState<string | undefined>();
  const [filterPositionId, setFilterPositionId] = useState<number | undefined>();

  const filteredTrashedUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return trashedUsers.filter((u) => {
      if (q && !u.name.toLowerCase().includes(q) && !u.email.toLowerCase().includes(q) && !(u.employeeCode || '').toLowerCase().includes(q)) return false;
      if (filterRole && u.role !== filterRole) return false;
      if (filterPositionId && u.position?.id !== filterPositionId) return false;
      return true;
    });
  }, [trashedUsers, search, filterRole, filterPositionId]);

  const refetch = () => queryClient.invalidateQueries({ queryKey: ['users-trash'] });

  const handleRestore = async () => {
    if (!restoring) return;
    try {
      setRestoreSubmitting(true);
      await usersApi.restoreUser(restoring.id);
      message.success(`Đã khôi phục tài khoản "${restoring.name}"`);
      setRestoring(null);
      refetch();
      invalidateUserLists(queryClient); // 9C
      // "Danh sách nhân viên" ở tab bên cạnh dùng useState/useEffect thô,
      // không phải react-query - khôi phục nghĩa là user XUẤT HIỆN LẠI ở
      // đó nên phải nhờ page cha tự fetchUsers() lại qua callback.
      onRestored?.();
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Khôi phục thất bại'));
    } finally {
      setRestoreSubmitting(false);
    }
  };

  const handleHardDelete = async () => {
    if (!hardDeleting) return;
    try {
      setHardDeleteSubmitting(true);
      await usersApi.hardDeleteUser(hardDeleting.id);
      message.success(`Đã xoá vĩnh viễn tài khoản "${hardDeleting.name}"`);
      setHardDeleting(null);
      refetch();
    } catch (err) {
      message.error(getApiErrorMessage(err, 'Xoá vĩnh viễn thất bại'));
    } finally {
      setHardDeleteSubmitting(false);
    }
  };

  const columns = [
    {
      title: 'Mã NV',
      dataIndex: 'employeeCode',
      key: 'employeeCode',
      width: 90,
      render: (val: string | null) => val || '—',
    },
    // Tối thiểu 170px: màn tablet (bảng cuộn ngang) tên không bị gãy 3-4 dòng.
    { title: 'Họ tên', dataIndex: 'name', key: 'name', width: 170 },
    { title: 'Email', dataIndex: 'email', key: 'email', width: 220, ellipsis: { showTitle: true } },
    {
      title: 'Chức vụ',
      dataIndex: 'role',
      key: 'role',
      width: 110,
      render: (role: string) => <Tag color={getRoleColor(role)}>{role?.toUpperCase()}</Tag>,
    },
    {
      title: 'Phòng ban',
      key: 'department',
      width: 140,
      render: (_: unknown, record: TrashedUser) => record.department?.name || <Text type="secondary">—</Text>,
    },
    {
      title: 'Vị trí',
      key: 'position',
      width: 120,
      render: (_: unknown, record: TrashedUser) => record.position?.name || <Text type="secondary">—</Text>,
    },
    {
      title: 'Đã xoá lúc',
      dataIndex: 'deletedAt',
      key: 'deletedAt',
      width: 140,
      render: (v: string) => dayjs(v).format('DD/MM/YYYY HH:mm'),
    },
    {
      title: 'Người xoá',
      key: 'deletedBy',
      width: 140,
      render: (_: unknown, record: TrashedUser) => record.deletedBy?.name || <Text type="secondary">—</Text>,
    },
    {
      title: 'Lý do xoá',
      key: 'reason',
      width: 180,
      render: (_: unknown, record: TrashedUser) =>
        record.approvalStatus === 'rejected' ? (
          <Space orientation="vertical" size={0}>
            <Tag color="red">Bị từ chối đăng ký</Tag>
            {record.rejectionReason ? <Text type="secondary">{record.rejectionReason}</Text> : null}
          </Space>
        ) : (
          <Text type="secondary">—</Text>
        ),
    },
    // USERS-IP-01: IP của tài khoản đã xoá (vd tài khoản spam tự đăng ký) để chặn ngay tại đây.
    ...(trashedUsers.some((u) => u.loginIps)
      ? [{
          title: 'IP đăng nhập',
          key: 'loginIps',
          width: 300,
          render: (_: unknown, record: TrashedUser) => <UserLoginIpCell loginIps={record.loginIps} email={record.email} />,
        }]
      : []),
    {
      // TRASH-UI-01: cột Thao tác trước đây không có độ rộng + bảng không cuộn ngang -> 2 nút tràn ra ngoài khung (nút
      // "Xoá vĩnh viễn" bị cắt). Giờ ghim phải, nút nhỏ xếp dọc, bảng cuộn ngang theo tổng độ rộng cột.
      title: 'Thao tác',
      key: 'action',
      width: 150,
      fixed: 'right' as const,
      render: (_: unknown, record: TrashedUser) => (
        <Space orientation="vertical" size={6}>
          <Button size="small" block icon={<UndoOutlined />} onClick={() => setRestoring(record)}>
            Khôi phục
          </Button>
          {canHardDelete && (
            <Button size="small" block danger icon={<DeleteOutlined />} onClick={() => setHardDeleting(record)}>
              Xoá vĩnh viễn
            </Button>
          )}
        </Space>
      ),
    },
  ];

  if (isLoading) {
    return (
      <div style={{ textAlign: 'center', padding: '40px 0' }}>
        <Spin size="large" />
      </div>
    );
  }

  return (
    <div>
      <ListFilterBar
        searchValue={search}
        onSearchChange={setSearch}
        searchPlaceholder="Tìm tên, email, mã NV..."
        dropdowns={[
          {
            key: 'role',
            placeholder: 'Vai trò',
            value: filterRole,
            onChange: setFilterRole,
            options: (roleColors || []).map((r) => ({
              value: r.code,
              label: <Tag color={resolveEntityColor(r.color)} style={{ marginInlineEnd: 0 }}>{r.name}</Tag>,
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
        ]}
      />
      <ResponsiveTable
        columns={columns}
        dataSource={filteredTrashedUsers}
        rowKey="id"
        locale={{ emptyText: trashedUsers.length === 0 ? '🗑️ Thùng rác trống - chưa có tài khoản nào bị xoá' : 'Không tìm thấy tài khoản nào khớp bộ lọc' }}
        pagination={false}
        scroll={{ x: scrollXOf(columns) }}
      />

      {/* Modal khôi phục */}
      <Modal
        title={`Khôi phục tài khoản: ${restoring?.name}`}
        open={!!restoring}
        onCancel={() => setRestoring(null)}
        onOk={handleRestore}
        confirmLoading={restoreSubmitting}
        okText="Khôi phục"
      >
        <Paragraph type="secondary">
          Tài khoản sẽ đăng nhập được lại và xuất hiện trở lại ở "Danh sách nhân viên".
        </Paragraph>
      </Modal>

      {/* Modal xoá vĩnh viễn - cảnh báo rõ KHÔNG THỂ hoàn tác */}
      <Modal
        title={
          <Space>
            <ExclamationCircleOutlined style={{ color: '#ff4d4f' }} />
            {`Xoá vĩnh viễn tài khoản: ${hardDeleting?.name}`}
          </Space>
        }
        open={!!hardDeleting}
        onCancel={() => setHardDeleting(null)}
        onOk={handleHardDelete}
        confirmLoading={hardDeleteSubmitting}
        okText="Tôi hiểu, xoá vĩnh viễn"
        okButtonProps={{ danger: true }}
      >
        <Paragraph>
          Hành động này <Text strong>KHÔNG THỂ hoàn tác</Text>. Toàn bộ dữ liệu khách
          hàng/deposit đang đứng tên tài khoản này sẽ tự động chuyển sang cho{' '}
          <Text strong>bạn</Text> (người bấm xoá), lịch sử giao-nhận data liên quan sẽ
          bị xoá hẳn.
        </Paragraph>
      </Modal>
    </div>
  );
};