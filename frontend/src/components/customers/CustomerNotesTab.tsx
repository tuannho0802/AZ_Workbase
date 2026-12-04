'use client';

import { useState } from 'react';
import { Card, Form, Input, Space, Select, Switch, Button, Typography, Empty, App, Popconfirm } from 'antd';
import { Tag } from '@/components/common/ThemedTag';
import { PlusOutlined, EditOutlined, DeleteOutlined, CheckOutlined, CloseOutlined } from '@ant-design/icons';
import { CustomerNote } from '@/lib/types/customer.types';
import { customersApi } from '@/lib/api/customers.api';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useMyPermissions } from '@/lib/hooks/useMyPermissions';
import { getApiErrorMessage } from '@/lib/utils/error-message.util';
import dayjs from 'dayjs';
import { themeBg, themeBorder, themeText } from '@/lib/user-settings/themed-colors';

const { Text } = Typography;

const NOTE_TYPE_OPTIONS = [
  { value: 'general', label: 'Chung' },
  { value: 'call', label: 'Cuộc gọi' },
  { value: 'meeting', label: 'Cuộc họp' },
  { value: 'follow_up', label: 'Theo dõi' },
];

interface Props {
  customerId: number;
  notes: CustomerNote[];
  onNoteAdded: (created?: CustomerNote) => void;
}

export const CustomerNotesTab = ({ customerId, notes, onNoteAdded }: Props) => {
  const [form] = Form.useForm();
  const [loading, setLoading] = useState(false);
  const { message } = App.useApp();
  const currentUser = useAuthStore((s) => s.user);
  const { can, scope } = useMyPermissions();

  // ⚠️ FIX BUG THẬT (báo cáo 18/9: user KHÔNG tạo được "phiếu gặp khách" -
  // tức ghi chú noteType='meeting'): form "Thêm ghi chú mới" TRƯỚC ĐÂY luôn
  // render bất kể role có `customer_notes.create` hay không - user vẫn bấm
  // "Thêm" được, request tới BE mới bị chặn 403 (permission) hoặc 404
  // (khách hàng ngoài phạm vi scope của quyền này) - vi phạm đúng rule bắt
  // buộc của dự án (SKILL_FILE_MANAGEMENT / custom instructions mục 4):
  // "Nếu BE 403 một endpoint, FE phải tự ẩn UI tương ứng trước khi user bấm
  // được vào, không để lộ ra rồi báo lỗi 403." Giờ ẩn hẳn form nếu role
  // không có `customer_notes.create` - đồng bộ với cách canEditNote/
  // canDeleteNote đã làm bên dưới cho sửa/xoá.
  const canCreateNote = can('customer_notes.create');

  // ⚠️ Đồng bộ với CustomersService.assertNoteManageable() (BE) - KHÔNG còn
  // bypass cứng "ghi chú của chính mình luôn sửa/xoá được" nữa. Giờ đây
  // HOÀN TOÀN theo scope thật của permission customer_notes.edit/.delete
  // (Admin cấu hình qua trang "Phân quyền", không cần migration để đổi):
  //  - Không có permission (scope null) -> luôn ẩn nút, KỂ CẢ ghi chú của
  //    chính mình.
  //  - scope='own' -> chỉ hiện nút với ghi chú CHÍNH MÌNH tạo.
  //  - scope='department'/'all' -> hiện nút với MỌI ghi chú (BE vẫn tự xác
  //    nhận lại phạm vi khách hàng khi request thật sự tới, đây chỉ là ẩn/
  //    hiện nút cho gọn giao diện).
  const canEditNote = (note: CustomerNote) => {
    const s = scope('customer_notes.edit');
    if (!s) return false;
    if (s === 'own') return note.createdBy === currentUser?.id;
    return true;
  };
  const canDeleteNote = (note: CustomerNote) => {
    const s = scope('customer_notes.delete');
    if (!s) return false;
    if (s === 'own') return note.createdBy === currentUser?.id;
    return true;
  };

  const [editingId, setEditingId] = useState<number | null>(null);
  const [editValue, setEditValue] = useState('');
  const [editSaving, setEditSaving] = useState(false);
  const [deletingId, setDeletingId] = useState<number | null>(null);

  const handleSubmit = async (values: { note: string; noteType: string; isImportant?: boolean }) => {
    setLoading(true);
    try {
      const created = await customersApi.createNote(customerId, values);
      message.success('Đã thêm ghi chú');
      form.resetFields();
      onNoteAdded(created as CustomerNote); // truyền note vừa tạo để parent hiện ngay (optimistic)
    } catch (error) {
      message.error(getApiErrorMessage(error, 'Lỗi khi thêm ghi chú'));
    } finally {
      setLoading(false);
    }
  };

  const startEdit = (note: CustomerNote) => {
    setEditingId(note.id);
    setEditValue(note.note);
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditValue('');
  };

  const saveEdit = async (noteId: number) => {
    if (!editValue.trim()) {
      message.error('Nội dung ghi chú không được để trống');
      return;
    }
    setEditSaving(true);
    try {
      await customersApi.updateNote(customerId, noteId, { note: editValue.trim() });
      message.success('Đã cập nhật ghi chú');
      cancelEdit();
      onNoteAdded(); // dùng lại callback refetch có sẵn (tên cũ nhưng đúng nhu cầu: load lại danh sách note)
    } catch (error) {
      message.error(getApiErrorMessage(error, 'Lỗi khi sửa ghi chú'));
    } finally {
      setEditSaving(false);
    }
  };

  const handleDelete = async (noteId: number) => {
    setDeletingId(noteId);
    try {
      await customersApi.deleteNote(customerId, noteId);
      message.success('Đã xoá ghi chú');
      onNoteAdded();
    } catch (error) {
      message.error(getApiErrorMessage(error, 'Lỗi khi xoá ghi chú'));
    } finally {
      setDeletingId(null);
    }
  };

  return (
    <div style={{ padding: '0px 8px' }}>
      {canCreateNote && (
        <Card size="small" title="Thêm ghi chú mới" style={{ marginBottom: 16 }}>
          <Form form={form} onFinish={handleSubmit} layout="vertical">
            <Form.Item name="note" rules={[{ required: true, message: 'Vui lòng nhập nội dung' }]}>
              <Input.TextArea placeholder="Nhập ghi chú quan trọng..." rows={3} />
            </Form.Item>
            <Space>
              <Form.Item name="noteType" initialValue="general" style={{ marginBottom: 0 }}>
                <Select style={{ width: 120 }} options={NOTE_TYPE_OPTIONS} />
              </Form.Item>
              <Form.Item name="isImportant" valuePropName="checked" style={{ marginBottom: 0 }}>
                <Switch checkedChildren="🔥" unCheckedChildren="Bình thường" />
              </Form.Item>
              <Button type="primary" htmlType="submit" loading={loading} icon={<PlusOutlined />}>
                Thêm
              </Button>
            </Space>
          </Form>
        </Card>
      )}

      <div className="notes-list" style={{ marginTop: 16 }}>
        {notes.length === 0 ? (
          <Empty description="Chưa có ghi chú nào" />
        ) : (
            notes.map((item: CustomerNote) => {
              const isEditing = editingId === item.id;
              return (
                <div
                  key={item.id}
                  style={{
                    padding: '12px',
                    borderBottom: `1px solid ${themeBorder('#f0f0f0')}`,
                    backgroundColor: item.isImportant ? themeBg('#fff1f0') : 'transparent',
                  borderRadius: item.isImportant ? '4px' : '0',
                }}
              >
                <Space style={{ marginBottom: 4, width: '100%', justifyContent: 'space-between' }}>
                  <Space>
                    <Text strong>{item.createdByUser?.name || 'Hệ thống'}</Text>
                      {/* ⚠️ FIX BUG THẬT (phát hiện khi rà soát audit log - xem
                        AuditDiffViewer.NOTE_TYPE_LABELS): trước đây hiện raw
                        code "general"/"call"... thay vì nhãn tiếng Việt đã có
                        sẵn ở NOTE_TYPE_OPTIONS phía trên. */}
                      <Tag color={item.isImportant ? 'error' : 'default'}>
                        {NOTE_TYPE_OPTIONS.find((o) => o.value === item.noteType)?.label || item.noteType}
                      </Tag>
                    <Text type="secondary" style={{ fontSize: '12px' }}>
                      {dayjs(item.createdAt).format('DD/MM/YYYY HH:mm')}
                    </Text>
                  </Space>
                  {!isEditing && (
                    <Space size={4}>
                      {canEditNote(item) && (
                        <Button
                          size="small"
                          type="text"
                          icon={<EditOutlined />}
                          onClick={() => startEdit(item)}
                        />
                      )}
                      {canDeleteNote(item) && (
                        <Popconfirm
                          title="Xoá ghi chú này?"
                          okText="Xoá"
                          cancelText="Huỷ"
                          onConfirm={() => handleDelete(item.id)}
                        >
                          <Button
                            size="small"
                            type="text"
                            danger
                            icon={<DeleteOutlined />}
                            loading={deletingId === item.id}
                          />
                        </Popconfirm>
                      )}
                    </Space>
                  )}
                </Space>

                {isEditing ? (
                  <div>
                    <Input.TextArea
                      value={editValue}
                      onChange={(e) => setEditValue(e.target.value)}
                      rows={3}
                      autoFocus
                      style={{ marginBottom: 8 }}
                    />
                    <Space>
                      <Button
                        size="small"
                        type="primary"
                        icon={<CheckOutlined />}
                        loading={editSaving}
                        onClick={() => saveEdit(item.id)}
                      >
                        Lưu
                      </Button>
                      <Button size="small" icon={<CloseOutlined />} onClick={cancelEdit}>
                        Huỷ
                      </Button>
                    </Space>
                  </div>
                ) : (
                  <div style={{ whiteSpace: 'pre-wrap', color: themeText('#262626'), fontSize: '14px' }}>{item.note}</div>
                )}

                  {/* Dòng hệ thống tự tạo: LUÔN hiện khi note đã từng được
                    sửa (editCount > 0) - hiện thời gian sửa cuối + số lần
                    đã sửa, bất kể người sửa cuối có phải chính người tạo
                    hay không. CHỈ thêm tên người sửa khi 2 người KHÁC NHAU
                    cùng chạm vào 1 note (updatedBy !== createdBy) - tự sửa
                    ghi chú của chính mình thì không cần nêu lại tên mình. */}
                  {!isEditing && item.editCount > 0 && (
                    <Text type="secondary" style={{ fontSize: '11px', fontStyle: 'italic', display: 'block', marginTop: 4 }}>
                      {item.updatedBy && item.updatedBy !== item.createdBy
                        ? `Đã chỉnh sửa cuối bởi ${item.updatedByUser?.fullName || item.updatedByUser?.name || 'Không xác định'}`
                        : 'Đã chỉnh sửa'}
                      {item.updatedAt ? ` · ${dayjs(item.updatedAt).format('DD/MM/YYYY HH:mm')}` : ''}
                      {` · ${item.editCount} lần`}
                    </Text>
                  )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};