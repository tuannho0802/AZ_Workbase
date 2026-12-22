'use client';

import { useState, useMemo } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Button,
  Space,
  App,
  Modal,
  Form,
  Select,
  Input,
  Typography,
  Spin,
} from 'antd';
import { Tag } from '@/components/common/ThemedTag';
import { CheckOutlined, CloseOutlined, MailOutlined, PhoneOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import { usersApi, PendingUser } from '@/lib/api/users.api';
import { useDepartments } from '@/lib/hooks/useDepartments';
import { useRoleColors } from '@/lib/hooks/useRoleColorMap';
import { usePositions } from '@/lib/hooks/usePositions';
import { getApiErrorMessage } from '@/lib/utils/error-message.util';
import { useAuthStore } from '@/lib/stores/auth.store';
import { resolveEntityColor } from '@/lib/utils/entityColor';
import { ListFilterBar } from '@/components/common/ListFilterBar';
import { ResponsiveTable } from '@/components/common/ResponsiveTable';
import { scrollXOf } from '@/lib/utils/table-scroll';
import { UserLoginIpCell } from '@/components/security/UserLoginIpCell';

const { Text, Paragraph } = Typography;



interface Props {
  onCountChange?: (count: number) => void;
}

export const PendingApprovalsTab = ({ onCountChange }: Props) => {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const { departments } = useDepartments();
  // ⚠️ FIX BUG THẬT (403 "GET /api/roles" khi Manager duyệt đăng ký): trước
  // đây dùng `useRoles()` (GET /roles, đòi `roles.view` - Manager không có
  // theo thiết kế). Chỉ cần code/name để build dropdown -> dùng
  // `useRoleColors()` (GET /roles/colors, không cần quyền đặc biệt).
  const { roleColors } = useRoleColors();
  const { user: currentUser } = useAuthStore();
  // ⚠️ MỚI - rà soát Vị trí 2026-09-10: BE (ApproveUserDto, findPendingApprovals()
  // đã JOIN 'position') hỗ trợ đầy đủ từ trước, FE (PendingUser type,
  // approveUser() API) cũng đã có sẵn field `positionId`/`position` - chỉ
  // riêng Form/Modal Duyệt ở đây chưa từng dùng tới, khiến người duyệt
  // không có cách nào xác nhận/đổi Vị trí ngay lúc duyệt (đối xứng Phòng ban).
  const { positions } = usePositions();
  // ⚠️ MỚI - "Manager Full trừ Admin": đối xứng users/page.tsx - BE
  // (approveUser()) đã chặn cứng, đây chỉ là lớp UX ẩn option 'admin' khỏi
  // dropdown khi người duyệt không phải Admin.
  const roleOptions = (roleColors || [])
    .filter((r: any) => currentUser?.role === 'admin' || r.code !== 'admin')
    .map((r: any) => ({ value: r.code, label: r.name, color: r.color }));
  const roleMap = new Map((roleColors || []).map((r: any) => [r.code, r.name]));
  // ⚠️ MỚI - đồng bộ pattern Tag màu (rà soát FE 2026-09-14) cho cả 3
  // dropdown Vai trò/Phòng ban/Vị trí ở modal Duyệt - trước chỉ text trơn.
  const renderColorTagOption = (option: { data: { label: string; color?: string } }) => (
    <Tag color={resolveEntityColor(option.data.color)} style={{ marginInlineEnd: 0 }}>{option.data.label}</Tag>
  );

  const [approving, setApproving] = useState<PendingUser | null>(null);
  const [approveForm] = Form.useForm();
  const [approveSubmitting, setApproveSubmitting] = useState(false);
  const [rejecting, setRejecting] = useState<PendingUser | null>(null);
  const [rejectForm] = Form.useForm();
  const [rejectSubmitting, setRejectSubmitting] = useState(false);

  const { data: pendingUsers = [], isLoading } = useQuery({
    queryKey: ['pending-approvals'],
    queryFn: async () => {
      const data = await usersApi.getPendingApprovals();
      onCountChange?.(data.length);
      return data;
    },
  });

  // Search/filter CLIENT-SIDE - danh sách chờ duyệt luôn BOUNDED (số tài
  // khoản chờ duyệt tại 1 thời điểm thường rất ít), không cần sửa BE.
  const [search, setSearch] = useState('');
  const [filterDepartmentId, setFilterDepartmentId] = useState<number | undefined>();
  // ⚠️ MỚI - đối xứng filterDepartmentId, rà soát 2026-09-14: `positions` đã
  // fetch sẵn ở trên (chỉ dùng cho Modal Duyệt) - danh sách chờ duyệt cũng
  // có field `position` nên lọc CLIENT-SIDE được luôn, không cần sửa BE.
  const [filterPositionId, setFilterPositionId] = useState<number | undefined>();

  const filteredPendingUsers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return pendingUsers.filter((u) => {
      if (q && !u.name.toLowerCase().includes(q) && !u.email.toLowerCase().includes(q) && !(u.employeeCode || '').toLowerCase().includes(q)) return false;
      if (filterDepartmentId && u.department?.id !== filterDepartmentId) return false;
      if (filterPositionId && u.position?.id !== filterPositionId) return false;
      return true;
    });
  }, [pendingUsers, search, filterDepartmentId, filterPositionId]);

  const refetch = () => queryClient.invalidateQueries({ queryKey: ['pending-approvals'] });

  const openApprove = (record: PendingUser) => {
    setApproving(record);
    approveForm.setFieldsValue({
      role: record.role, // mặc định 'employee' (hardcode ở BE lúc đăng ký) - admin/assistant có thể đổi ngay lúc duyệt
      departmentId: record.department?.id,
      positionId: record.position?.id,
    });
  };

  const handleApprove = async () => {
    if (!approving) return;
    try {
      const values = await approveForm.validateFields();
      setApproveSubmitting(true);
      await usersApi.approveUser(approving.id, {
        role: values.role,
        departmentId: values.departmentId,
        positionId: values.positionId,
      });
      message.success(`Đã duyệt tài khoản "${approving.name}"`);
      setApproving(null);
      refetch();
    } catch (err) {
      if (err && typeof err === 'object' && 'errorFields' in err) return; // lỗi validate form, không phải lỗi API
      message.error(getApiErrorMessage(err, 'Duyệt thất bại'));
    } finally {
      setApproveSubmitting(false);
    }
  };

  const handleReject = async () => {
    if (!rejecting) return;
    try {
      const values = await rejectForm.validateFields();
      setRejectSubmitting(true);
      await usersApi.rejectUser(rejecting.id, { reason: values.reason });
      message.success(`Đã từ chối tài khoản "${rejecting.name}"`);
      setRejecting(null);
      rejectForm.resetFields();
      refetch();
    } catch (err) {
      if (err && typeof err === 'object' && 'errorFields' in err) return;
      message.error(getApiErrorMessage(err, 'Từ chối thất bại'));
    } finally {
      setRejectSubmitting(false);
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
    {
      title: 'Liên hệ',
      key: 'contact',
      render: (_: unknown, record: PendingUser) => (
        <Space orientation="vertical" size={0}>
          <Space size={4}>
            <MailOutlined style={{ fontSize: 12, color: '#8c8c8c' }} />
            <Text style={{ fontSize: 13 }}>{record.email}</Text>
          </Space>
          {record.phone && (
            <Space size={4}>
              <PhoneOutlined style={{ fontSize: 12, color: '#8c8c8c' }} />
              <Text style={{ fontSize: 13 }}>{record.phone}</Text>
            </Space>
          )}
        </Space>
      ),
    },
    {
      title: 'Phòng ban đăng ký',
      key: 'department',
      render: (_: unknown, record: PendingUser) => record.department?.name || <Text type="secondary">Chưa chọn</Text>,
    },
    {
      title: 'Vị trí đăng ký',
      key: 'position',
      render: (_: unknown, record: PendingUser) => record.position?.name || <Text type="secondary">Chưa chọn</Text>,
    },
    {
      title: 'Ngày đăng ký',
      dataIndex: 'createdAt',
      key: 'createdAt',
      render: (v: string) => dayjs(v).format('DD/MM/YYYY HH:mm'),
    },
    // USERS-IP-01: IP đăng ký / lần thử đăng nhập -> nhận ra tài khoản lạ và chặn IP trước khi duyệt.
    ...(pendingUsers.some((u) => u.loginIps)
      ? [{
          title: 'IP đăng ký / đăng nhập',
          key: 'loginIps',
          width: 300,
          render: (_: unknown, record: PendingUser) => <UserLoginIpCell loginIps={record.loginIps} email={record.email} />,
        }]
      : []),
    {
      title: 'Thao tác',
      key: 'action',
      width: 210,
      fixed: 'right' as const,
      render: (_: unknown, record: PendingUser) => (
        <Space>
          <Button type="primary" icon={<CheckOutlined />} onClick={() => openApprove(record)}>
            Duyệt
          </Button>
          <Button danger icon={<CloseOutlined />} onClick={() => setRejecting(record)}>
            Từ chối
          </Button>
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
            key: 'department',
            placeholder: 'Phòng ban đăng ký',
            value: filterDepartmentId,
            onChange: setFilterDepartmentId,
            options: departments.map((d: any) => ({
              value: Number(d.id),
              label: <Tag color={resolveEntityColor(d.color)} style={{ marginInlineEnd: 0 }}>{d.name}</Tag>,
            })),
          },
          {
            key: 'position',
            placeholder: 'Vị trí đăng ký',
            value: filterPositionId,
            onChange: setFilterPositionId,
            options: positions.map((p) => ({
              value: Number(p.id),
              label: <Tag color={resolveEntityColor(p.color)} style={{ marginInlineEnd: 0 }}>{p.name}</Tag>,
            })),
          },
        ]}
      />
      <ResponsiveTable
        columns={columns}
        dataSource={filteredPendingUsers}
        rowKey="id"
        locale={{ emptyText: pendingUsers.length === 0 ? '✅ Không có tài khoản nào đang chờ duyệt' : 'Không tìm thấy tài khoản nào khớp bộ lọc' }}
        pagination={false}
        scroll={{ x: scrollXOf(columns) }}
      />

      {/* Modal Duyệt - cho phép chỉnh role/phòng ban ngay lúc duyệt, đỡ phải sửa lại lần 2 */}
      <Modal
        title={`Duyệt tài khoản: ${approving?.name}`}
        open={!!approving}
        onCancel={() => setApproving(null)}
        onOk={handleApprove}
        confirmLoading={approveSubmitting}
        okText="Xác nhận duyệt"
      >
        <Paragraph type="secondary">
          Xác nhận vai trò và phòng ban chính thức cho tài khoản này trước khi duyệt.
        </Paragraph>
        <Form form={approveForm} layout="vertical">
          <Form.Item name="role" label="Vai trò" rules={[{ required: true, message: 'Vui lòng chọn vai trò' }]}>
            <Select options={roleOptions} optionLabelProp="label" optionRender={renderColorTagOption} popupMatchSelectWidth={false} />
          </Form.Item>
          <Form.Item name="departmentId" label="Phòng ban">
            <Select
              placeholder="Chọn phòng ban"
              allowClear
              options={departments.map((d: any) => ({ value: Number(d.id), label: d.name, color: d.color }))}
              optionLabelProp="label"
              optionRender={renderColorTagOption}
              popupMatchSelectWidth={false}
            />
          </Form.Item>
          <Form.Item name="positionId" label="Vị trí">
            <Select
              placeholder="Chọn vị trí"
              allowClear
              showSearch={{ optionFilterProp: "label" }}
              options={positions.map((p: any) => ({ value: Number(p.id), label: p.name, color: p.color }))}
              optionLabelProp="label"
              optionRender={renderColorTagOption}
              popupMatchSelectWidth={false}
            />
          </Form.Item>
        </Form>
      </Modal>

      {/* Modal Từ chối - lý do không bắt buộc nhưng khuyến khích ghi rõ */}
      <Modal
        title={`Từ chối tài khoản: ${rejecting?.name}`}
        open={!!rejecting}
        // FIX: trước đây Huỷ KHÔNG xoá ô "Lý do" -> mở Từ chối cho người khác thấy sẵn lý do gõ dở cho người trước
        // (dễ gửi nhầm lý do của A cho B). Form chỉ reset ở nhánh thành công.
        onCancel={() => { setRejecting(null); rejectForm.resetFields(); }}
        onOk={handleReject}
        confirmLoading={rejectSubmitting}
        okText="Xác nhận từ chối"
        okButtonProps={{ danger: true }}
      >
        <Form form={rejectForm} layout="vertical">
          <Form.Item name="reason" label="Lý do từ chối (không bắt buộc)">
            <Input.TextArea rows={3} placeholder="Vd: Email không thuộc công ty, thông tin không hợp lệ..." />
          </Form.Item>
        </Form>
      </Modal>
    </div>
  );
};