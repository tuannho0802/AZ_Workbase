'use client';

import { Input, Space, Typography } from 'antd';
import { parsePageRange } from '@/lib/doc-tools/page-range';

/** Ô nhập khoảng trang + báo ngay số trang đã chọn hoặc lỗi cú pháp. */
export function PageRangeField({
  label,
  value,
  onChange,
  pageCount,
  disabled,
  placeholder = 'Vd: 1-3, 5, 8-  (để trống = tất cả)',
}: {
  label: string;
  value: string;
  onChange: (v: string) => void;
  pageCount: number | null;
  disabled?: boolean;
  placeholder?: string;
}) {
  const parsed = pageCount ? parsePageRange(value, pageCount) : null;
  return (
    <Space orientation="vertical" size={4} style={{ width: '100%', maxWidth: 480 }}>
      <Typography.Text strong>{label}</Typography.Text>
      <Input value={value} onChange={(e) => onChange(e.target.value)} placeholder={placeholder} disabled={disabled} status={parsed && !parsed.ok ? 'error' : undefined} allowClear aria-label={label} />
      {parsed &&
        (parsed.ok ? (
          <Typography.Text type="secondary">
            {parsed.pages.length}/{pageCount} trang được chọn. Có thể gõ &quot;chẵn&quot;, &quot;lẻ&quot;.
          </Typography.Text>
        ) : (
          <Typography.Text type="danger">{parsed.error}</Typography.Text>
        ))}
    </Space>
  );
}
