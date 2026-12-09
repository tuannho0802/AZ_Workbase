'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Alert, App, Button, Empty, Modal, Popconfirm, Skeleton, Table, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { Tag } from '@/components/common/ThemedTag';
import { fanpageKpiApi, type KpiBackup, type KpiBackupTotals } from '@/lib/api/fanpage-kpi.api';
import { getApiErrorMessage, hasGlobalErrorToast } from '@/lib/utils/error-message.util';
import { dmy, fmtNum, vnClock } from './kpi-format';
import { KpiPageLink } from './KpiPageLink';

const { Text } = Typography;

const REASON: Record<string, { label: string; color: string }> = {
  replace: { label: 'Trước khi bot quét lại', color: 'blue' },
  merge: { label: 'Trước khi quét bù', color: 'purple' },
  restore: { label: 'Trước khi khôi phục', color: 'orange' },
};

const Totals = ({ t }: { t: KpiBackupTotals | null }) =>
  t ? (
    <span>
      <Text strong>{fmtNum(t.clipCount)}</Text> clip{t.postCount ? ` + ${fmtNum(t.postCount)} bài viết` : ''} · {fmtNum(t.totalViews)} xem · {fmtNum(t.totalLikes)} cảm xúc · {fmtNum(t.totalComments)} bình luận
    </span>
  ) : (
    <Text type="secondary">chưa có số liệu</Text>
  );

/**
 * Bản sao lưu số liệu của NGÀY ĐANG XEM: server chụp số liệu (Page, ngày) ngay trước mỗi lần bot ghi đè (quét lại, quét bù)
 * hoặc khôi phục. Quét lại 1 ngày cũ mà bot đọc sai (vd Facebook bị đăng xuất) -> chọn bản trước đó và Khôi phục.
 * Khôi phục cũng sao lưu số hiện tại trước, nên làm ngược lại được. Giữ `retentionDays` ngày (mặc định 7).
 */
export default function KpiBackupsModal({ open, date, canManage, onClose }: { open: boolean; date?: string; canManage: boolean; onClose: () => void }) {
  const { message } = App.useApp();
  const queryClient = useQueryClient();
  const q = useQuery({
    queryKey: ['fanpage-kpi', 'backups', date],
    queryFn: () => fanpageKpiApi.getBackups(date!),
    enabled: open && !!date,
  });
  const restore = useMutation({
    mutationFn: (id: number) => fanpageKpiApi.restoreBackup(id),
    onSuccess: (r) => {
      message.success(`Đã khôi phục: ${fmtNum(r.clipCount)} clip${r.postCount ? `, ${fmtNum(r.postCount)} bài viết` : ''}, ${fmtNum(r.totalViews)} lượt xem`);
      void queryClient.invalidateQueries({ queryKey: ['fanpage-kpi'] });
    },
    onError: (e) => {
      if (!hasGlobalErrorToast(e)) message.error(getApiErrorMessage(e, 'Không khôi phục được'));
    },
  });

  const columns: ColumnsType<KpiBackup> = [
    { title: 'Page', dataIndex: 'pageName', width: 170, render: (name: string, b) => <KpiPageLink id={b.fanpageId} name={name} /> },
    {
      title: 'Sao lưu lúc',
      width: 170,
      render: (_, b) => (
        <span>
          {vnClock(b.createdAt, true)}
          <br />
          <Tag color={REASON[b.reason]?.color ?? 'default'}>{REASON[b.reason]?.label ?? b.reason}</Tag>
        </span>
      ),
    },
    { title: 'Số liệu trong bản sao lưu', render: (_, b) => <Totals t={b.backup} /> },
    { title: 'Số liệu hiện tại', render: (_, b) => <Totals t={b.current} /> },
    ...(canManage
      ? [
          {
            title: '',
            width: 110,
            render: (_: unknown, b: KpiBackup) => (
              <Popconfirm
                title="Khôi phục bản sao lưu này?"
                description={<div style={{ maxWidth: 300 }}>Số liệu hiện tại của Page này (ngày {date ? dmy(date) : ''}) sẽ được sao lưu trước rồi thay bằng số trong bản sao lưu.</div>}
                okText="Khôi phục"
                cancelText="Không"
                onConfirm={() => restore.mutate(b.id)}
              >
                <Button size="small" type="primary" loading={restore.isPending && restore.variables === b.id}>
                  Khôi phục
                </Button>
              </Popconfirm>
            ),
          },
        ]
      : []),
  ];

  return (
    <Modal open={open} onCancel={onClose} footer={null} width={1000} title={`Bản sao lưu số liệu ngày ${date ? dmy(date, true) : ''}`} destroyOnHidden>
      <Alert
        type="info"
        showIcon
        style={{ marginBottom: 12 }}
        title={`Mỗi lần bot ghi đè số liệu (quét lại / quét bù) hoặc khôi phục, số liệu cũ của Page đó được sao lưu tự động và giữ ${q.data?.retentionDays ?? 7} ngày.`}
        description="Quét lại 1 ngày cũ mà bot đọc sai (vd Facebook bị đăng xuất làm ra 0 clip) thì chọn bản sao lưu trước lượt quét đó và bấm Khôi phục."
      />
      {q.isLoading ? (
        <Skeleton active />
      ) : !q.data?.backups.length ? (
        <Empty description="Ngày này chưa có bản sao lưu nào (chưa bị ghi đè lần nào trong thời gian giữ)." />
      ) : (
        <Table rowKey="id" size="small" columns={columns} dataSource={q.data.backups} pagination={{ pageSize: 10, hideOnSinglePage: true }} scroll={{ x: 900 }} />
      )}
    </Modal>
  );
}
