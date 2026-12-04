'use client';

import React from 'react';
import { Tooltip } from 'antd';
import { Tag } from '@/components/common/ThemedTag';
import { ClockCircleOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import type { PeriodicTask } from '@/lib/api/periodic-tasks.api';
import { themeText } from '@/lib/user-settings/themed-colors';

/**
 * Hiện log giờ ngay dưới "Ngày thực hiện":
 *  - dòng 1 (xanh): lần ĐẦU chuyển sang status bật ghi giờ (vd "Đang làm 09:15" = lúc User nhận và bắt đầu làm)
 *  - dòng 2 (cam): lần chuyển GẦN NHẤT, chỉ hiện khi khác lần đầu
 *  - dòng cuối (xám): giờ tạo Task (created_at). Tooltip có đủ ngày + giờ + phút.
 */
export const TaskTimeLog: React.FC<{ task: PeriodicTask }> = ({ task }) => {
  const s = task.timeLogSummary;
  const created = task.createdAt ? dayjs(task.createdAt) : null;
  const isSameAsFirst = s && s.count > 1 ? s.last.changedAt !== s.first.changedAt : false;

  const fmt = (iso: string) => {
    const d = dayjs(iso);
    return d.isSame(dayjs(), 'day') ? d.format('HH:mm') : d.format('HH:mm DD/MM');
  };

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 2, alignItems: 'center', marginTop: 2 }}>
      {s && (
        <Tooltip title={`${s.first.statusName}: ${dayjs(s.first.changedAt).format('HH:mm DD/MM/YYYY')}`}>
          <Tag color="blue" icon={<ClockCircleOutlined />} style={{ marginInlineEnd: 0, fontSize: 12 }}>
            {s.first.statusName} {fmt(s.first.changedAt)}
          </Tag>
        </Tooltip>
      )}
      {s && isSameAsFirst && (
        <Tooltip title={`Lần đổi gần nhất (${s.count} lần): ${dayjs(s.last.changedAt).format('HH:mm DD/MM/YYYY')}`}>
          <Tag color="orange" icon={<ClockCircleOutlined />} style={{ marginInlineEnd: 0, fontSize: 12 }}>
            {s.last.statusName} {fmt(s.last.changedAt)}
          </Tag>
        </Tooltip>
      )}
      {created && (
        <span style={{ fontSize: 11, color: themeText('rgba(0,0,0,0.45)') }} title={`Tạo lúc ${created.format('HH:mm DD/MM/YYYY')}`}>
          Tạo {created.format('HH:mm')}
        </span>
      )}
    </div>
  );
};
