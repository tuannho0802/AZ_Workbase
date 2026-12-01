'use client';

import { useState } from 'react';
import { App, Avatar, Button, Empty, Input, Modal, Popconfirm, Spin, Tag, Timeline, Tooltip, Typography } from 'antd';
import { DeleteOutlined, MessageOutlined, SendOutlined, UserOutlined } from '@ant-design/icons';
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
            footer={null}
            width={640}
            title={
                <span>
                    <MessageOutlined style={{ marginInlineEnd: 8 }} />
                    Feedback - &quot;{task.title}&quot;
                    {data && data.length > 0 && <Tag style={{ marginInlineStart: 8 }}>{data.length}</Tag>}
                </span>
            }
            destroyOnHidden
        >
            <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 16 }}>
                <Input.TextArea
                    value={content}
                    onChange={(e) => setContent(e.target.value)}
                    placeholder="Nhập feedback cho Task này… (Ctrl + Enter để gửi)"
                    autoSize={{ minRows: 2, maxRows: 6 }}
                    maxLength={MAX_LEN}
                    showCount
                    onKeyDown={(e) => {
                        if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) {
                            e.preventDefault();
                            submit();
                        }
                    }}
                />
                <div style={{ display: 'flex', justifyContent: 'flex-end' }}>
                    <Button type="primary" icon={<SendOutlined />} onClick={submit} loading={createMut.isPending} disabled={!content.trim()}>
                        Gửi feedback
                    </Button>
                </div>
            </div>

            <div style={{ maxHeight: '55vh', overflowY: 'auto', paddingTop: 4 }}>
                {isLoading ? (
                    <Spin />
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
                                    <div>
                                        <div style={{ display: 'flex', alignItems: 'center', gap: 8, flexWrap: 'wrap' }}>
                                            <Avatar size={20} icon={<UserOutlined />} style={{ backgroundColor: '#1677ff' }} />
                                            <Text strong>{fb.user.name}</Text>
                                            {fb.user.deleted && <Tag style={{ fontSize: 11, marginInlineEnd: 0 }}>Đã xoá</Tag>}
                                            <Tooltip title={at.format('HH:mm:ss DD/MM/YYYY')}>
                                                <Text type="secondary" style={{ fontSize: 12 }}>
                                                    {at.format('HH:mm DD/MM/YYYY')}
                                                </Text>
                                            </Tooltip>
                                            {i === 0 && <Tag color="blue" style={{ fontSize: 11, marginInlineEnd: 0 }}>Mới nhất</Tag>}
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
                                                    <Button size="small" type="text" danger icon={<DeleteOutlined />} aria-label="Xoá feedback" style={{ marginInlineStart: 'auto' }} />
                                                </Popconfirm>
                                            )}
                                        </div>
                                        <div style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word', marginTop: 4 }}>{fb.content}</div>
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
