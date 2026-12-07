'use client';

import { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Drawer, Empty, Form, Input, Modal, Popconfirm, Radio, Select, Space, Switch, Table, Tooltip, Typography } from 'antd';
import { Tag } from '@/components/common/ThemedTag';
import { DeleteOutlined, EditOutlined, EyeOutlined, PlusOutlined } from '@ant-design/icons';
import {
  SUPERVISOR_SCOPE_LABELS,
  TASK_SUPERVISORS_QUERY_KEY,
  taskSupervisorsApi,
  type SupervisorScope,
  type TaskSupervisor,
  type UpsertTaskSupervisorPayload,
} from '@/lib/api/periodic-task-supervisors.api';
import { useUsersList } from '@/lib/hooks/useUsers';
import { useDepartments } from '@/lib/hooks/useDepartments';
import { useIsMobile } from '@/lib/hooks/useIsMobile';
import { getApiErrorMessage } from '@/lib/utils/error-message.util';

const { Text, Paragraph } = Typography;

/** Bỏ dấu để tìm "tuan" ra "Tuấn". */
const fold = (s: string) => s.normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/đ/g, 'd').replace(/Đ/g, 'D').toLowerCase();
const searchable = { filterOption: (input: string, opt?: { label?: unknown }) => fold(String(opt?.label ?? '')).includes(fold(input)) };

const MAX_TAGS = 4;
const TagList = ({ items, color }: { items: { id: number; name: string }[]; color: string }) => (
  <Space size={[4, 4]} wrap>
    {items.slice(0, MAX_TAGS).map((x) => (
      <Tag key={x.id} color={color} style={{ margin: 0 }}>
        {x.name}
      </Tag>
    ))}
    {items.length > MAX_TAGS && (
      <Tooltip title={items.slice(MAX_TAGS).map((x) => x.name).join(', ')}>
        <Tag style={{ margin: 0 }}>+{items.length - MAX_TAGS}</Tag>
      </Tooltip>
    )}
  </Space>
);

interface FormValues {
  userId?: number;
  scope: SupervisorScope;
  departmentIds?: number[];
  userIds?: number[];
  isActive: boolean;
  note?: string;
}

/**
 * Cài đặt NGƯỜI GIÁM SÁT Công việc định kỳ (quyền `periodic_task_supervisors.manage`, mặc định chỉ Admin).
 * Người giám sát nhận thông báo thay đổi của Task không phải của mình theo phạm vi: toàn bộ hệ thống / N phòng ban /
 * N người (Task họ phụ trách chính / phụ hoặc tạo). Họ KHÔNG hiện trên giao diện của Task.
 * Người được bổ nhiệm phải XEM ĐƯỢC các Task trong phạm vi (bấm thông báo -> mở Task): Modal kiểm tra quyền thật của
 * họ (`check-access`), thiếu thì cảnh báo + khoá nút Lưu (BE cũng chặn).
 */
export function TaskSupervisorsDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { message } = App.useApp();
  const isMobile = useIsMobile();
  const qc = useQueryClient();
  const [form] = Form.useForm<FormValues>();
  const [editing, setEditing] = useState<TaskSupervisor | 'new' | null>(null);
  // Giá trị ban đầu của form - truyền qua `initialValues` (Modal huỷ nội dung khi đóng, Form gắn lại MỖI lần mở; gán
  // bằng setFieldsValue trước lúc Form gắn vào sẽ bị mất -> công tắc "Nhận thông báo" từng hiện sai là Tạm dừng).
  const [formInit, setFormInit] = useState<FormValues>({ scope: 'all', isActive: true });
  const scope = Form.useWatch('scope', form);
  const selectedUserId = Form.useWatch('userId', form);
  const watchedDeptIds = Form.useWatch('departmentIds', form);
  const watchedUserIds = Form.useWatch('userIds', form);
  const activeSwitch = Form.useWatch('isActive', form);
  const targetUserId = editing === 'new' ? selectedUserId : (editing as TaskSupervisor | null)?.userId;

  // Kiểm tra quyền truy cập của người được bổ nhiệm theo phạm vi đang chọn (chỉ đọc, BE không lưu gì).
  const accessPayload = useMemo(
    () => ({
      scope: (scope ?? 'all') as SupervisorScope,
      departmentIds: scope === 'departments' ? [...(watchedDeptIds ?? [])].sort((a, b) => a - b) : undefined,
      userIds: scope === 'users' ? [...(watchedUserIds ?? [])].sort((a, b) => a - b) : undefined,
    }),
    [scope, watchedDeptIds, watchedUserIds],
  );
  const accessReady =
    !!editing &&
    !!targetUserId &&
    (accessPayload.scope === 'all' ||
      (accessPayload.scope === 'departments' && !!accessPayload.departmentIds?.length) ||
      (accessPayload.scope === 'users' && !!accessPayload.userIds?.length));
  const access = useQuery({
    queryKey: ['periodic-task-supervisors', 'check-access', targetUserId, accessPayload],
    queryFn: () => taskSupervisorsApi.checkAccess(targetUserId as number, accessPayload),
    enabled: accessReady,
    staleTime: 30_000,
  });
  // Chỉ chặn khi ĐANG BẬT nhận thông báo (tạm dừng thì cho lưu để sửa dần - BE cũng vậy).
  const accessBlocked = accessReady && activeSwitch !== false && access.data?.ok === false;

  const q = useQuery({ queryKey: TASK_SUPERVISORS_QUERY_KEY, queryFn: taskSupervisorsApi.list, enabled: open });
  const { users } = useUsersList();
  const { departments } = useDepartments();
  const list = q.data ?? [];

  const activeUsers = useMemo(
    () => (users as { id: number; name: string; isActive?: boolean }[]).filter((u) => u.isActive !== false),
    [users],
  );
  const existingIds = new Set(list.map((s) => s.userId));

  const save = useMutation({
    mutationFn: ({ userId, payload }: { userId: number; payload: UpsertTaskSupervisorPayload }) => taskSupervisorsApi.upsert(userId, payload),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: TASK_SUPERVISORS_QUERY_KEY });
      message.success(editing === 'new' ? 'Đã thêm người giám sát' : 'Đã lưu người giám sát');
      setEditing(null);
    },
    onError: (e) => message.error(getApiErrorMessage(e, 'Lưu người giám sát thất bại')),
  });
  const toggle = useMutation({
    mutationFn: (s: TaskSupervisor) =>
      taskSupervisorsApi.upsert(s.userId, {
        scope: s.scope,
        departmentIds: s.departments.map((d) => d.id),
        userIds: s.watchedUsers.map((u) => u.id),
        isActive: !s.isActive,
      }),
    onSuccess: (r) => {
      void qc.invalidateQueries({ queryKey: TASK_SUPERVISORS_QUERY_KEY });
      message.success(r.isActive ? 'Đã bật lại nhận thông báo' : 'Đã tạm dừng nhận thông báo');
    },
    onError: (e) => message.error(getApiErrorMessage(e, 'Không đổi được trạng thái')),
  });
  const remove = useMutation({
    mutationFn: (userId: number) => taskSupervisorsApi.remove(userId),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: TASK_SUPERVISORS_QUERY_KEY });
      message.success('Đã bỏ người giám sát');
    },
    onError: (e) => message.error(getApiErrorMessage(e, 'Không bỏ được người giám sát')),
  });

  const openForm = (s: TaskSupervisor | 'new') => {
    setEditing(s);
    setFormInit(
      s === 'new'
        ? { userId: undefined, scope: 'all', departmentIds: [], userIds: [], isActive: true, note: '' }
        : {
            userId: s.userId,
            scope: s.scope,
            departmentIds: s.departments.map((d) => d.id),
            userIds: s.watchedUsers.map((u) => u.id),
            isActive: s.isActive,
            note: s.note ?? '',
          },
    );
  };

  const submit = async () => {
    let v: Awaited<ReturnType<typeof form.validateFields>>;
    try {
      v = await form.validateFields();
    } catch {
      return; // form đã tự hiện lỗi dưới ô (vd "Chọn ít nhất 1 người") - không ném ra ngoài thành unhandled rejection
    }
    const userId = editing === 'new' ? v.userId! : (editing as TaskSupervisor).userId;
    save.mutate({
      userId,
      payload: {
        scope: v.scope,
        departmentIds: v.scope === 'departments' ? v.departmentIds : undefined,
        userIds: v.scope === 'users' ? v.userIds : undefined,
        isActive: v.isActive,
        note: v.note?.trim() || null,
      },
    });
  };

  return (
    <Drawer
      open={open}
      onClose={onClose}
      title={
        <Space>
          <EyeOutlined /> Người giám sát Công việc
        </Space>
      }
      size={isMobile ? '100%' : 760}
      extra={
        <Button type="primary" icon={<PlusOutlined />} onClick={() => openForm('new')}>
          {isMobile ? 'Thêm' : 'Thêm người giám sát'}
        </Button>
      }
    >
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 16 }}
        title="Người giám sát nhận thông báo thay đổi của Công việc mà họ không phụ trách"
        description={
          <ul style={{ margin: '4px 0 0', paddingInlineStart: 18 }}>
            <li>
              Nhận đúng các thông báo như người phụ trách chính/phụ (tạo, đổi trạng thái, đổi người phụ trách, checklist, feedback, khoá, xoá,
              khôi phục...) kèm <b>nhắc hạn, quá hạn</b> và <b>chuyển phòng ban</b>, mở đầu bằng “[Giám sát]”.
            </li>
            <li>
              Phạm vi: <b>Toàn bộ hệ thống</b>, <b>Theo phòng ban</b> (Task thuộc hoặc vừa rời các phòng ban đã chọn) hoặc <b>Theo người</b> (Task mà
              những người đã chọn là phụ trách chính, phụ hoặc người tạo).
            </li>
            <li>Người giám sát phải có quyền <b>xem</b> các Công việc trong phạm vi giám sát - thiếu quyền sẽ được cảnh báo khi bổ nhiệm.</li>
            <li>Người giám sát <b>không hiện</b> trên giao diện của bất kỳ Công việc nào.</li>
          </ul>
        }
      />
      <Table<TaskSupervisor>
        rowKey="userId"
        size="middle"
        loading={q.isLoading}
        dataSource={list}
        pagination={false}
        scroll={{ x: 640 }}
        locale={{ emptyText: <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có người giám sát" /> }}
        columns={[
          {
            title: 'Người giám sát',
            key: 'user',
            width: 180,
            render: (_, s) => (
              <Space orientation="vertical" size={0}>
                <Text strong>{s.user?.name ?? `#${s.userId}`}</Text>
                {s.user && !s.user.isActive && <Tag color="error">Tài khoản bị khoá</Tag>}
                {s.note && (
                  <Text type="secondary" style={{ fontSize: 12 }}>
                    {s.note}
                  </Text>
                )}
              </Space>
            ),
          },
          {
            title: 'Phạm vi giám sát',
            key: 'scope',
            render: (_, s) => (
              <Space orientation="vertical" size={4}>
                <Tag color={s.scope === 'all' ? 'purple' : s.scope === 'departments' ? 'blue' : 'cyan'} style={{ margin: 0 }}>
                  {SUPERVISOR_SCOPE_LABELS[s.scope]}
                </Tag>
                {s.scope === 'departments' && <TagList items={s.departments} color="geekblue" />}
                {s.scope === 'users' && <TagList items={s.watchedUsers} color="default" />}
              </Space>
            ),
          },
          {
            title: 'Nhận thông báo',
            key: 'active',
            width: 120,
            render: (_, s) => (
              <Switch
                checked={s.isActive}
                loading={toggle.isPending && toggle.variables?.userId === s.userId}
                onChange={() => toggle.mutate(s)}
                checkedChildren="Bật"
                unCheckedChildren="Dừng"
                aria-label={`Nhận thông báo - ${s.user?.name ?? s.userId}`}
              />
            ),
          },
          {
            title: '',
            key: 'actions',
            width: 90,
            render: (_, s) => (
              <Space size={0}>
                <Button type="text" icon={<EditOutlined />} onClick={() => openForm(s)} aria-label="Sửa" />
                <Popconfirm
                  title={`Bỏ ${s.user?.name ?? 'người này'} khỏi danh sách giám sát?`}
                  description="Họ sẽ không còn nhận thông báo của Công việc không phải của mình."
                  okText="Bỏ"
                  okButtonProps={{ danger: true }}
                  cancelText="Huỷ"
                  onConfirm={() => remove.mutate(s.userId)}
                >
                  <Button type="text" danger icon={<DeleteOutlined />} aria-label="Bỏ người giám sát" />
                </Popconfirm>
              </Space>
            ),
          },
        ]}
      />

      <Modal
        open={!!editing}
        title={editing === 'new' ? 'Thêm người giám sát' : `Sửa phạm vi giám sát - ${(editing as TaskSupervisor | null)?.user?.name ?? ''}`}
        okText="Lưu"
        cancelText="Huỷ"
        confirmLoading={save.isPending}
        okButtonProps={{ disabled: accessBlocked }}
        onOk={() => void submit()}
        onCancel={() => setEditing(null)}
        destroyOnHidden
        width={560}
      >
        <Form form={form} layout="vertical" preserve={false} initialValues={formInit}>
          {editing === 'new' && (
            <Form.Item name="userId" label="Người giám sát" rules={[{ required: true, message: 'Chọn người giám sát' }]}>
              <Select
                showSearch={searchable}
                placeholder="Chọn nhân viên"
                options={activeUsers.filter((u) => !existingIds.has(u.id)).map((u) => ({ value: u.id, label: u.name }))}
              />
            </Form.Item>
          )}
          <Form.Item name="scope" label="Giám sát" rules={[{ required: true }]}>
            <Radio.Group
              optionType="button"
              buttonStyle="solid"
              options={(Object.keys(SUPERVISOR_SCOPE_LABELS) as SupervisorScope[]).map((k) => ({ value: k, label: SUPERVISOR_SCOPE_LABELS[k] }))}
            />
          </Form.Item>
          {scope === 'all' && (
            <Paragraph type="secondary" style={{ marginTop: -8 }}>
              Nhận thông báo thay đổi của mọi Công việc định kỳ trong hệ thống.
            </Paragraph>
          )}
          {scope === 'departments' && (
            <Form.Item
              name="departmentIds"
              label="Phòng ban"
              extra="Công việc thuộc các phòng ban này."
              rules={[{ required: true, type: 'array', min: 1, message: 'Chọn ít nhất 1 phòng ban' }]}
            >
              <Select mode="multiple" showSearch={searchable} placeholder="Chọn phòng ban" options={departments.map((d) => ({ value: d.id, label: d.name }))} />
            </Form.Item>
          )}
          {scope === 'users' && (
            <Form.Item
              name="userIds"
              label="Những người được giám sát"
              extra="Công việc mà một trong những người này là phụ trách chính, phụ hoặc người tạo."
              rules={[{ required: true, type: 'array', min: 1, message: 'Chọn ít nhất 1 người' }]}
            >
              <Select
                mode="multiple"
                showSearch={searchable}
                placeholder="Chọn nhân viên"
                options={activeUsers
                  .filter((u) => u.id !== (editing === 'new' ? selectedUserId : (editing as TaskSupervisor | null)?.userId))
                  .map((u) => ({ value: u.id, label: u.name }))}
              />
            </Form.Item>
          )}
          {accessBlocked && access.data?.message && (
            <Alert
              type="warning"
              showIcon
              role="alert"
              style={{ marginBottom: 16 }}
              title={access.data.message}
              description="Vào Phân quyền, cấp quyền “Xem” Công việc định kỳ với phạm vi đủ rộng (Toàn bộ, hoặc Phòng ban kèm phân công quản lý phòng ban), rồi quay lại bổ nhiệm. Hoặc chọn Tạm dừng để lưu trước."
            />
          )}
          <Form.Item name="isActive" label="Nhận thông báo" valuePropName="checked">
            <Switch checkedChildren="Bật" unCheckedChildren="Tạm dừng" />
          </Form.Item>
          <Form.Item name="note" label="Ghi chú">
            <Input maxLength={255} placeholder="VD: Trưởng phòng Media giám sát team Content" />
          </Form.Item>
        </Form>
      </Modal>
    </Drawer>
  );
}
