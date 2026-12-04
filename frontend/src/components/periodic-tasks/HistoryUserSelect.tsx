'use client';

import { Avatar, Select, Space } from 'antd';
import { Tag } from '@/components/common/ThemedTag';
import { useRoleColorMap } from '@/lib/hooks/useRoleColorMap';

export interface HistoryUserOption {
  id: number;
  name: string;
  role?: string;
  department?: { name?: string } | null;
}

/** Bỏ dấu tiếng Việt để gõ "tuan" vẫn ra "Tuấn". */
const fold = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase();

/**
 * Chọn 1 nhân viên để lọc Lịch sử Công việc (ô "Người thực hiện" / "Phụ trách chính/phụ"). Tìm được không dấu.
 */
export function HistoryUserSelect({
  users,
  value,
  onChange,
  placeholder,
  ariaLabel,
  loading,
}: {
  users: HistoryUserOption[];
  value?: number;
  onChange: (v: number | undefined) => void;
  placeholder: string;
  ariaLabel: string;
  loading?: boolean;
}) {
  const { getRoleColor } = useRoleColorMap();
  return (
    <Select<number>
      allowClear
      showSearch={{ filterOption: (input, opt) => fold(String(opt?.label ?? '')).includes(fold(input)) }}
      placeholder={placeholder}
      aria-label={ariaLabel}
      loading={loading}
      style={{ width: '100%' }}
      value={value}
      onChange={(v) => onChange(v ?? undefined)}
      popupMatchSelectWidth={false}
      options={users.map((u) => ({ value: u.id, label: u.name, user: u }))}
      optionRender={(opt) => {
        const u = (opt.data as { user: HistoryUserOption }).user;
        return (
          <Space size={4} align="center">
            <Avatar size={20} style={{ backgroundColor: getRoleColor(u.role ?? ''), fontSize: 11 }}>
              {u.name?.[0]?.toUpperCase()}
            </Avatar>
            <span style={{ fontSize: 13 }}>{u.name}</span>
            {u.department?.name && <Tag style={{ fontSize: 10, lineHeight: '16px', padding: '0 4px', margin: 0 }}>{u.department.name}</Tag>}
          </Space>
        );
      }}
    />
  );
}
