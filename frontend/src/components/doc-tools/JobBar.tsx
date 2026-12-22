'use client';

import { Alert, Button, Progress, Space, Typography } from 'antd';
import type { ReactNode } from 'react';
import type { JobProgress } from '@/lib/doc-tools/use-doc-job';

/** Nút chạy + thanh tiến độ + nút Huỷ + lỗi, dùng chung cho mọi công cụ. */
export function JobBar({
  running,
  progress,
  error,
  onRun,
  onCancel,
  runLabel,
  disabled,
  disabledReason,
  extra,
}: {
  running: boolean;
  progress: JobProgress | null;
  error: string | null;
  onRun: () => void;
  onCancel: () => void;
  runLabel: string;
  disabled?: boolean;
  disabledReason?: string;
  extra?: ReactNode;
}) {
  return (
    <Space orientation="vertical" style={{ width: '100%' }}>
      <Space wrap>
        <Button type="primary" onClick={onRun} loading={running} disabled={disabled && !running}>
          {runLabel}
        </Button>
        {running && <Button onClick={onCancel}>Huỷ</Button>}
        {extra}
        {!running && disabled && disabledReason && <Typography.Text type="secondary">{disabledReason}</Typography.Text>}
      </Space>
      {running && progress && (
        <div aria-live="polite">
          <Typography.Text type="secondary">{progress.label}</Typography.Text>
          {progress.percent === null ? (
            <Progress percent={100} status="active" showInfo={false} size="small" />
          ) : (
            <Progress percent={Math.round(progress.percent)} status="active" size="small" />
          )}
        </div>
      )}
      {error && <Alert type="error" showIcon title={error} />}
    </Space>
  );
}
