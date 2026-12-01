'use client';

import { useState } from 'react';
import { Button, Tooltip, Typography, theme } from 'antd';
import { MessageOutlined, PlusOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import type { PeriodicTask } from '@/lib/api/periodic-tasks.api';
import { useOpenTaskFeedback, useTaskFeedbackLimit } from './TaskFeedbackContext';
import { TaskFeedbackModal } from './TaskFeedbackModal';

const { Text } = Typography;

/**
 * Ô FEEDBACK: N feedback GẦN NHẤT (N = bộ lọc "Feedback hiển thị", mặc định 2) - tên người gửi, thời gian, nội dung
 * (rút gọn 3 dòng, rê chuột xem đủ). "Xem tất cả" / "+" mở Modal timeline đầy đủ + ô gửi feedback.
 * Modal chỉ mount khi mở (hook dữ liệu không chạy cho từng dòng của bảng).
 */
export function TaskFeedbackCell({ task, compact = false }: { task: PeriodicTask; compact?: boolean }) {
    const { token } = theme.useToken();
    const limit = useTaskFeedbackLimit();
    const openShared = useOpenTaskFeedback();
    // Có Provider của trang -> mở Modal dùng chung (không bị đóng khi bảng tải lại); không có -> Modal riêng của ô.
    const [openLocal, setOpenLocal] = useState(false);
    const openModal = () => (openShared ? openShared(task) : setOpenLocal(true));
    const total = task.feedbackCount ?? task.latestFeedbacks?.length ?? 0;
    const shown = (task.latestFeedbacks ?? []).slice(0, limit);

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6, minWidth: compact ? 0 : 200 }}>
            {shown.length === 0 ? (
                <Text type="secondary" style={{ fontSize: 12, fontStyle: 'italic' }}>Chưa có feedback</Text>
            ) : (
                shown.map((fb) => (
                    <div key={fb.id} style={{ borderInlineStart: `3px solid ${token.colorPrimaryBorder}`, paddingInlineStart: 6 }}>
                        <div style={{ fontSize: 11, color: token.colorTextSecondary }}>
                            <Text strong style={{ fontSize: 12 }}>{fb.user.name}</Text> · {dayjs(fb.createdAt).format('HH:mm DD/MM')}
                            {(fb.editCount ?? 0) > 0 && <span title={fb.editedAt ? `Sửa lần cuối ${dayjs(fb.editedAt).format('HH:mm DD/MM/YYYY')}` : undefined}> · đã sửa</span>}
                        </div>
                        <Tooltip title={<span style={{ whiteSpace: 'pre-wrap' }}>{fb.content}</span>} styles={{ root: { maxWidth: 420 } }}>
                            <div
                                style={{
                                    fontSize: 12,
                                    whiteSpace: 'pre-wrap',
                                    wordBreak: 'break-word',
                                    display: '-webkit-box',
                                    WebkitLineClamp: 3,
                                    WebkitBoxOrient: 'vertical',
                                    overflow: 'hidden',
                                }}
                            >
                                {fb.content}
                            </div>
                        </Tooltip>
                    </div>
                ))
            )}
            <div style={{ display: 'flex', gap: 4, alignItems: 'center', flexWrap: 'wrap' }}>
                {total > 0 && (
                    <Button size="small" type="link" icon={<MessageOutlined />} style={{ padding: 0 }} onClick={openModal}>
                        {total > shown.length ? `Xem tất cả (${total})` : 'Timeline'}
                    </Button>
                )}
                <Button size="small" icon={<PlusOutlined />} onClick={openModal} aria-label="Thêm feedback">
                    {total === 0 ? 'Feedback' : null}
                </Button>
            </div>
            {!openShared && openLocal && <TaskFeedbackModal task={task} open onClose={() => setOpenLocal(false)} />}
        </div>
    );
}
