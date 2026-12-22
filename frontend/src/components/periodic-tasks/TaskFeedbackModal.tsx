'use client';

import { useState } from 'react';
import { App, Avatar, Button, Divider, Empty, Input, Modal, Popconfirm, Spin, Timeline, Tooltip, Typography, theme } from 'antd';
import { Tag } from '@/components/common/ThemedTag';
import { DeleteOutlined, EditOutlined, HistoryOutlined, SendOutlined, UserOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import type { PeriodicTask } from '@/lib/api/periodic-tasks.api';
import { useAuthStore } from '@/lib/stores/auth.store';
import {
    useCreatePeriodicTaskFeedback,
    useDeletePeriodicTaskFeedback,
    usePeriodicTaskFeedbacks,
    useUpdatePeriodicTaskFeedback,
} from '@/lib/hooks/usePeriodicTaskFeedbacks';
import { useMyPermissions } from '@/lib/hooks/useMyPermissions';
import { TaskFeedbackEditsModal } from './TaskFeedbackEditsModal';
import { useInFlightGuard } from '@/lib/periodic-tasks/in-flight-guard';

const { Text } = Typography;
const MAX_LEN = 2000;

/**
 * Modal FEEDBACK của 1 Task: ô gửi feedback + TIMELINE toàn bộ feedback (mới nhất trên cùng) kèm tên người gửi
 * và thời gian.
 *  - SỬA: chỉ feedback của CHÍNH MÌNH (mọi role, kể cả Admin). Feedback đã sửa có nhãn "Đã sửa".
 *  - Lịch sử sửa (nội dung trước/sau): cần quyền `periodic_tasks.feedback_history_view`.
 *  - XOÁ: của chính mình (Admin xoá được mọi feedback).
 */
export function TaskFeedbackModal({ task, open, onClose }: { task: Pick<PeriodicTask, 'id' | 'title'>; open: boolean; onClose: () => void }) {
    const { message } = App.useApp();
    const { token } = theme.useToken();
    const me = useAuthStore((s) => s.user);
    const isAdmin = (me as { role?: string } | null)?.role === 'admin';
    const { data, isLoading } = usePeriodicTaskFeedbacks(open ? task.id : null);
    const createMut = useCreatePeriodicTaskFeedback();
    const deleteMut = useDeletePeriodicTaskFeedback();
    const updateMut = useUpdatePeriodicTaskFeedback();
    const { can } = useMyPermissions();
    const canViewHistory = can('periodic_tasks.feedback_history_view');
    const [content, setContent] = useState('');
    const [editingId, setEditingId] = useState<number | null>(null);
    const [editingText, setEditingText] = useState('');
    const [historyFor, setHistoryFor] = useState<number | null>(null);
    // C-TASK-12: Enter trong ô nhập KHÔNG bị `loading` của nút chặn -> Enter 2 lần (hoặc Enter rồi bấm Gửi) trước khi request
    // đầu xong = 2 feedback giống hệt nhau + 2 lượt thông báo. Cờ đồng bộ theo từng thao tác.
    const inFlight = useInFlightGuard();

    const startEdit = (id: number, text: string) => {
        setEditingId(id);
        setEditingText(text);
    };
    const cancelEdit = () => {
        setEditingId(null);
        setEditingText('');
    };
    const saveEdit = (id: number, original: string) => {
        const text = editingText.trim();
        if (!text) {
            message.error('Nội dung feedback không được để trống');
            return;
        }
        if (text === original) {
            cancelEdit();
            return;
        }
        if (!inFlight.tryStart(`edit:${id}`)) return;
        updateMut.mutate(
            { taskId: task.id, feedbackId: id, content: text },
            {
                onSettled: () => inFlight.finish(`edit:${id}`),
                onSuccess: () => {
                    message.success('Đã sửa feedback');
                    cancelEdit();
                },
                onError: (err: unknown) => {
                    const msg = (err as { response?: { data?: { message?: string | string[] } } })?.response?.data?.message;
                    message.error((Array.isArray(msg) ? msg[0] : msg) || 'Sửa feedback thất bại');
                },
            },
        );
    };

    const submit = () => {
        const text = content.trim();
        if (!text) return;
        if (!inFlight.tryStart('create')) return;
        createMut.mutate(
            { taskId: task.id, content: text },
            {
                onSettled: () => inFlight.finish('create'),
                onSuccess: () => {
                    setContent('');
                    message.success('Đã gửi feedback');
                },
                onError: (err: unknown) => {
                    const msg = (err as { response?: { data?: { message?: string | string[] } } })?.response?.data?.message;
                    message.error((Array.isArray(msg) ? msg[0] : msg) || 'Gửi feedback thất bại');
                },
            },
        );
    };

    return (
        <Modal
            open={open}
            onCancel={onClose}
            footer={<Button onClick={onClose}>Đóng</Button>}
            width={640}
            title={`Feedback - "${task.title}"`}
            destroyOnHidden
        >
            {/* Ô gửi: cùng bố cục ô "Thêm checklist item" (ô nhập + nút bên phải, đếm ký tự bên dưới). */}
            <div style={{ display: 'flex', gap: 8, alignItems: 'flex-end' }}>
                <Input.TextArea
                    value={content}
                    onChange={(e) => setContent(e.target.value)}
                    placeholder="Nhập feedback cho Task này..."
                    autoSize={{ minRows: 1, maxRows: 8 }}
                    maxLength={MAX_LEN}
                    onPressEnter={(e) => {
                        // Enter = gửi, Shift + Enter = xuống dòng (giống ô thêm checklist).
                        if (!e.shiftKey) {
                            e.preventDefault();
                            submit();
                        }
                    }}
                    style={{ flex: 1 }}
                />
                <Button type="primary" icon={<SendOutlined />} onClick={submit} loading={createMut.isPending} disabled={!content.trim()}>
                    Gửi
                </Button>
            </div>
            <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 4 }}>
                <Text type="secondary" style={{ fontSize: 12 }}>Enter để gửi, Shift + Enter để xuống dòng</Text>
                <Text type="secondary" style={{ fontSize: 12 }}>
                    {content.length}/{MAX_LEN}
                </Text>
            </div>

            <Divider style={{ margin: '20px 0 12px' }} />

            <div style={{ marginBottom: 12 }}>
                <Text strong>Lịch sử feedback ({data?.length ?? 0}):</Text>
                <Text type="secondary" style={{ marginLeft: 8, fontSize: 12 }}>
                    Mới nhất ở trên cùng - bảng Task chỉ hiện vài feedback gần nhất.
                </Text>
            </div>

            <div style={{ maxHeight: '50vh', overflowY: 'auto', paddingTop: 4 }}>
                {isLoading ? (
                    <div style={{ textAlign: 'center', padding: 24 }}>
                        <Spin />
                    </div>
                ) : !data?.length ? (
                    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có feedback nào" />
                ) : (
                    <Timeline
                        items={data.map((fb, i) => {
                            const at = dayjs(fb.createdAt);
                            const isMine = fb.user.id != null && fb.user.id === me?.id;
                            const canDelete = isAdmin || isMine;
                            const isEditing = editingId === fb.id;
                            const edited = (fb.editCount ?? 0) > 0 && !!fb.editedAt;
                            return {
                                color: i === 0 ? 'blue' : 'gray',
                                content: (
                                    <div
                                        style={{
                                            border: `1px solid ${token.colorBorderSecondary}`,
                                            borderRadius: token.borderRadiusLG,
                                            padding: '8px 12px',
                                            background: i === 0 ? token.colorPrimaryBg : undefined,
                                        }}
                                    >
                                        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
                                            <Avatar size={22} icon={<UserOutlined />} style={{ backgroundColor: token.colorPrimary, flexShrink: 0 }} />
                                            <div style={{ flex: 1, minWidth: 0 }}>
                                                <Text strong>{fb.user.name}</Text>
                                                {fb.user.deleted && <Tag style={{ fontSize: 11, marginInlineStart: 6 }}>Đã xoá</Tag>}
                                                <div>
                                                    <Tooltip title={at.format('HH:mm:ss DD/MM/YYYY')}>
                                                        <Text type="secondary" style={{ fontSize: 12 }}>
                                                            {at.format('HH:mm DD/MM/YYYY')}
                                                        </Text>
                                                    </Tooltip>
                                                </div>
                                            </div>
                                            {edited &&
                                                (canViewHistory ? (
                                                    <Tooltip title={`Sửa ${fb.editCount} lần, gần nhất ${dayjs(fb.editedAt).format('HH:mm DD/MM/YYYY')} - bấm để xem lịch sử sửa`}>
                                                        <Tag
                                                            icon={<HistoryOutlined />}
                                                            color="gold"
                                                            style={{ marginInlineEnd: 0, cursor: 'pointer' }}
                                                            onClick={() => setHistoryFor(fb.id)}
                                                        >
                                                            Đã sửa ({fb.editCount})
                                                        </Tag>
                                                    </Tooltip>
                                                ) : (
                                                    <Tooltip title={`Sửa lần cuối ${dayjs(fb.editedAt).format('HH:mm DD/MM/YYYY')}`}>
                                                        <Tag color="gold" style={{ marginInlineEnd: 0 }}>Đã sửa</Tag>
                                                    </Tooltip>
                                                ))}
                                            {i === 0 && <Tag color="blue" style={{ marginInlineEnd: 0 }}>Mới nhất</Tag>}
                                            {isMine && !isEditing && (
                                                <Tooltip title="Sửa feedback của bạn">
                                                    <Button size="small" type="text" icon={<EditOutlined />} aria-label="Sửa feedback" onClick={() => startEdit(fb.id, fb.content)} />
                                                </Tooltip>
                                            )}
                                            {canDelete && (
                                                <Popconfirm
                                                    title="Xoá feedback này?"
                                                    okText="Xoá"
                                                    cancelText="Huỷ"
                                                    okButtonProps={{ danger: true }}
                                                    onConfirm={() =>
                                                        deleteMut.mutate(
                                                            { taskId: task.id, feedbackId: fb.id },
                                                            { onSuccess: () => message.success('Đã xoá feedback') },
                                                        )
                                                    }
                                                >
                                                    <Button size="small" type="text" danger icon={<DeleteOutlined />} aria-label="Xoá feedback" />
                                                </Popconfirm>
                                            )}
                                        </div>
                                        {isEditing ? (
                                            <div style={{ marginTop: 6 }}>
                                                <Input.TextArea
                                                    value={editingText}
                                                    onChange={(e) => setEditingText(e.target.value)}
                                                    autoSize={{ minRows: 1, maxRows: 8 }}
                                                    maxLength={MAX_LEN}
                                                    autoFocus
                                                    onPressEnter={(e) => {
                                                        if (!e.shiftKey) {
                                                            e.preventDefault();
                                                            saveEdit(fb.id, fb.content);
                                                        }
                                                    }}
                                                    onKeyDown={(e) => {
                                                        if (e.key === 'Escape') cancelEdit();
                                                    }}
                                                />
                                                <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8, marginTop: 6 }}>
                                                    <Button size="small" onClick={cancelEdit}>
                                                        Huỷ
                                                    </Button>
                                                    <Button size="small" type="primary" loading={updateMut.isPending} onClick={() => saveEdit(fb.id, fb.content)}>
                                                        Lưu
                                                    </Button>
                                                </div>
                                            </div>
                                        ) : (
                                            <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', marginTop: 6 }}>{fb.content}</div>
                                        )}
                                    </div>
                                ),
                            };
                        })}
                    />
                )}
            </div>
            {historyFor != null && (
                <TaskFeedbackEditsModal taskId={task.id} feedbackId={historyFor} onClose={() => setHistoryFor(null)} />
            )}
        </Modal>
    );
}
