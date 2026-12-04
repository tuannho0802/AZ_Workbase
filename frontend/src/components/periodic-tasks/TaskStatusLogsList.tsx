'use client';

import React from 'react';
import { Empty, Spin, Timeline, Typography } from 'antd';
import { Tag } from '@/components/common/ThemedTag';
import dayjs from 'dayjs';
import { usePeriodicTaskStatusLogs } from '@/lib/hooks/usePeriodicTasks';

const { Text } = Typography;

/**
 * Lịch sử chuyển trạng thái (ngày/giờ/phút) của 1 Task - chỉ gồm các status đang bật "Ghi log giờ"
 * ở /quan-ly-trang-thai-cong-viec. Mới nhất ở trên.
 */
export const TaskStatusLogsList: React.FC<{ taskId: number }> = ({ taskId }) => {
  const { data, isLoading } = usePeriodicTaskStatusLogs(taskId);

  if (isLoading) return <Spin size="small" />;
  if (!data?.length) {
    return <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có log (chưa chuyển sang trạng thái nào bật ghi giờ)" />;
  }

  return (
    <Timeline
      items={data.map((log) => ({
        content: (
          <div>
            <Text strong>{dayjs(log.changedAt).format('HH:mm DD/MM/YYYY')}</Text>
            <div>
              {log.fromStatus ? <Tag color={log.fromStatus.color}>{log.fromStatus.name}</Tag> : <Text type="secondary">Tạo mới</Text>}
              {' → '}
              <Tag color={log.toStatus.color}>{log.toStatus.name}</Tag>
            </div>
            <Text type="secondary">Bởi {log.changedBy?.name ?? 'Không xác định'}</Text>
          </div>
        ),
      }))}
    />
  );
};
