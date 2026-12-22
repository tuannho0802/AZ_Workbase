'use client';

import { Alert, Typography } from 'antd';

export function PdfFileSummary({ loading, pageCount, error }: { loading: boolean; pageCount: number | null; error: string | null }) {
  if (error) return <Alert type="error" showIcon title={error} />;
  if (loading) return <Typography.Text type="secondary">Đang đọc số trang…</Typography.Text>;
  if (pageCount === null) return null;
  return <Typography.Text>File có <b>{pageCount}</b> trang.</Typography.Text>;
}
