'use client';

import Link from 'next/link';
import { Avatar, Space, Tooltip, Typography } from 'antd';
import { Tag } from '@/components/common/ThemedTag';
import { ExportOutlined, UserOutlined } from '@ant-design/icons';
import { useRoleColorMap } from '@/lib/hooks/useRoleColorMap';
import { periodicTaskFocusHref, type PeriodicTaskAuditLogGlobal } from '@/lib/types/periodic-task-audit.types';

const { Text } = Typography;

const ROLE_LABELS: Record<string, string> = { admin: 'Admin', manager: 'Manager', assistant: 'Assistant', employee: 'Employee' };

/** Tên Công việc - bấm để mở đúng Task (Task đã xoá: không mở được, xem ở Thùng rác). */
export const TaskLink = ({ task, fontSize = 13 }: { task: PeriodicTaskAuditLogGlobal['task']; fontSize?: number }) =>
  task.deletedAt ? (
    <Space size={4}>
      <Text delete type="secondary" style={{ fontSize }}>{task.title}</Text>
      <Tooltip title="Công việc đã bị xoá - khôi phục ở Công việc định kỳ › Thùng rác để mở lại">
        <Tag color="error" style={{ fontSize: 10, margin: 0 }}>Đã xoá</Tag>
      </Tooltip>
    </Space>
  ) : (
    <Tooltip title="Mở Công việc này">
      <Link href={periodicTaskFocusHref(task.id)} style={{ fontSize, fontWeight: 500 }} onClick={(e) => e.stopPropagation()}>
        {task.title} <ExportOutlined style={{ fontSize: 11, opacity: 0.7 }} />
      </Link>
    </Tooltip>
  );

/** 1 người (tên + nhãn vai trò). `hint` = nhãn phụ (vd "Chính người phụ trách"). */
export const PersonCell = ({ person, hint, compact }: { person?: { name: string; role: string } | null; hint?: string; compact?: boolean }) => {
  const { getRoleColor } = useRoleColorMap();
  if (!person) return <Text type="secondary">—</Text>;
  return (
    <Space size={compact ? 6 : 8}>
      <Avatar size={compact ? 18 : 28} icon={<UserOutlined />} style={{ backgroundColor: '#1890ff' }} />
      <Space orientation={compact ? 'horizontal' : 'vertical'} size={compact ? 4 : 0} wrap>
        <Text strong={!compact} style={{ fontSize: compact ? 12 : 13 }}>{person.name}</Text>
        <Space size={4} wrap>
          <Tag color={getRoleColor(person.role)} style={{ fontSize: compact ? 9 : 10, margin: 0 }}>
            {ROLE_LABELS[person.role] || person.role}
          </Tag>
          {hint && <Tag style={{ fontSize: compact ? 9 : 10, margin: 0 }}>{hint}</Tag>}
        </Space>
      </Space>
    </Space>
  );
};

