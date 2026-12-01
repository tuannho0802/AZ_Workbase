'use client';

import { useState } from 'react';
import { App, Avatar, Button, Divider, Empty, Input, Modal, Popconfirm, Spin, Tag, Timeline, Tooltip, Typography, theme } from 'antd';
import { DeleteOutlined, SendOutlined, UserOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import type { PeriodicTask } from '@/lib/api/periodic-tasks.api';
import { useAuthStore } from '@/lib/stores/auth.store';
import {
    useCreatePeriodicTaskFeedback,
    useDeletePeriodicTaskFeedback,
    usePeriodicTaskFeedbacks,
} from '@/lib/hooks/usePeriodicTaskFeedbacks';

const { Text } = Typography;
const MAX_LEN = 2000;

/**
 * Modal FEEDBACK của 1 Task: ô gửi feedback + TIMELINE toàn bộ feedback (mới nhất trên cùng) kèm tên người gửi
 * và thời gian. Xoá được feedback của chính mình (Admin xoá được mọi feedback).
 */
export function TaskFeedbackModal({ task, open, onClose }: { task: Pick<PeriodicTask, 'id' | 'title'>; open: boolean; onClose: () => void }) {
    const { message } = App.useApp();
    const { token } = theme.useToken();
    const me = useAuthStore((s) => s.user);
    const isAdmin = (me as { role?: string } | null)?.role === 'admin';
    const { data, isLoading } = usePeriodicTaskFeedbacks(open ? task.id : null);
    const createMut = useCreatePeriodicTaskFeedback();
    const deleteMut = useDeletePeriodicTaskFeedback();
    const [content, setContent] = useState('');

    const submit = () => {
        const text = content.trim();
        if (!text) return;
        createMut.mutate(
            { taskId: task.id, content: text },
            {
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
                            const canDelete = isAdmin || (fb.user.id != null && fb.user.id === me?.id);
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
                                            {i === 0 && <Tag color="blue" style={{ marginInlineEnd: 0 }}>Mới nhất</Tag>}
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
                                        <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', marginTop: 6 }}>{fb.content}</div>
                                    </div>
                                ),
                            };
                        })}
                    />
                )}
            </div>
        </Modal>
    );
}
