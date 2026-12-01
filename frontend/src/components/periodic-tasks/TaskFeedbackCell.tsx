'use client';

import { useState, type CSSProperties } from 'react';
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

    // Gọn: mỗi feedback = 1 dòng tên/giờ (11px) + nội dung tối đa 2 dòng (rê chuột xem đủ); nút ở cùng 1 dòng cuối.
    const clamp2: CSSProperties = {
        fontSize: 12,
        lineHeight: 1.4,
        whiteSpace: 'pre-wrap',
        wordBreak: 'break-word',
        display: '-webkit-box',
        WebkitLineClamp: 2,
        WebkitBoxOrient: 'vertical',
        overflow: 'hidden',
    };

    return (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 4, minWidth: compact ? 0 : 160 }}>
            {shown.map((fb) => (
                <Tooltip
                    key={fb.id}
                    placement="left"
                    title={
                        <span style={{ whiteSpace: 'pre-wrap' }}>
                            <b>{fb.user.name}</b> · {dayjs(fb.createdAt).format('HH:mm DD/MM/YYYY')}
                            {'\n'}
                            {fb.content}
                        </span>
                    }
                    styles={{ root: { maxWidth: 420 } }}
                >
                    <div style={{ borderInlineStart: `2px solid ${token.colorPrimaryBorder}`, paddingInlineStart: 6, cursor: 'pointer' }} onClick={openModal}>
                        <div style={{ fontSize: 11, lineHeight: 1.3, color: token.colorTextSecondary, whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
                            <Text strong style={{ fontSize: 11 }}>{fb.user.name}</Text> · {dayjs(fb.createdAt).format('HH:mm DD/MM')}
                            {(fb.editCount ?? 0) > 0 && ' · đã sửa'}
                        </div>
                        <div style={clamp2}>{fb.content}</div>
                    </div>
                </Tooltip>
            ))}
            <div style={{ display: 'flex', gap: 4, alignItems: 'center', justifyContent: 'space-between' }}>
                {total > 0 ? (
                    <Button size="small" type="link" icon={<MessageOutlined />} style={{ padding: 0, height: 20, fontSize: 12 }} onClick={openModal}>
                        {total > shown.length ? `Tất cả (${total})` : 'Xem'}
                    </Button>
                ) : (
                    <Text type="secondary" style={{ fontSize: 12, fontStyle: 'italic' }}>Chưa có feedback</Text>
                )}
                <Tooltip title="Thêm feedback">
                    <Button size="small" type="text" icon={<PlusOutlined />} onClick={openModal} aria-label="Thêm feedback" style={{ height: 20, width: 22 }} />
                </Tooltip>
            </div>
            {!openShared && openLocal && <TaskFeedbackModal task={task} open onClose={() => setOpenLocal(false)} />}
        </div>
    );
}
