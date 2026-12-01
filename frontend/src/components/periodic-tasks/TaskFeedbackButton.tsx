'use client';

import { useState } from 'react';
import { Badge, Button, Tooltip } from 'antd';
import { MessageOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import type { PeriodicTask } from '@/lib/api/periodic-tasks.api';
import { useOpenTaskFeedback } from './TaskFeedbackContext';
import { TaskFeedbackModal } from './TaskFeedbackModal';

/**
 * Nút Feedback GỌN (1 icon + số feedback) cho các view chật: Kanban, Lịch tháng (mobile)... Bấm mở Modal Feedback
 * (dùng chung của trang nếu có `TaskFeedbackProvider`, không thì Modal riêng). Tooltip xem nhanh feedback mới nhất.
 * `stopDrag`: chặn dnd-kit (Kanban) / click của thẻ cha bắt sự kiện khi bấm nút.
 */
export function TaskFeedbackButton({
    task,
    size = 'small',
    stopDrag = false,
    type = 'default',
}: {
    task: PeriodicTask;
    size?: 'small' | 'middle';
    stopDrag?: boolean;
    type?: 'default' | 'text';
}) {
    const openShared = useOpenTaskFeedback();
    const [openLocal, setOpenLocal] = useState(false);
    const count = task.feedbackCount ?? task.latestFeedbacks?.length ?? 0;
    const latest = task.latestFeedbacks?.[0];

    const tip =
        count === 0 ? (
            'Chưa có feedback - bấm để thêm'
        ) : (
            <span style={{ whiteSpace: 'pre-wrap' }}>
                <b>{count} feedback</b>
                {latest && (
                    <>
                        {'\n'}Mới nhất: <b>{latest.user.name}</b> · {dayjs(latest.createdAt).format('HH:mm DD/MM')}
                        {'\n'}
                        {latest.content.length > 160 ? `${latest.content.slice(0, 160)}…` : latest.content}
                    </>
                )}
            </span>
        );

    return (
        <>
            <Tooltip title={tip} styles={{ root: { maxWidth: 360 } }}>
                <Badge count={count} size="small" offset={[-2, 2]} color="#722ed1">
                    <Button
                        size={size}
                        type={type}
                        icon={<MessageOutlined />}
                        aria-label={`Feedback (${count})`}
                        onPointerDown={stopDrag ? (e) => e.stopPropagation() : undefined}
                        onClick={(e) => {
                            e.stopPropagation();
                            if (openShared) openShared(task);
                            else setOpenLocal(true);
                        }}
                    />
                </Badge>
            </Tooltip>
            {!openShared && openLocal && <TaskFeedbackModal task={task} open onClose={() => setOpenLocal(false)} />}
        </>
    );
}
