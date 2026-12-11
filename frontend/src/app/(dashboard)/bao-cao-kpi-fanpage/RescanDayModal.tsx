'use client';

import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Alert, Button, Modal, Radio, Space, Spin, Typography } from 'antd';
import { fanpageKpiApi, type BotScanWrite } from '@/lib/api/fanpage-kpi.api';
import { dmy, vnClock } from './kpi-format';

const { Text } = Typography;

const OPTIONS: { value: BotScanWrite; title: string; desc: string }[] = [
  {
    value: 'missing',
    title: 'Chỉ quét Page còn thiếu',
    desc: 'Page đã có số liệu chốt giữ nguyên, bot chỉ quét Page chưa có / mới tạm tính. Nhanh nhất.',
  },
  {
    value: 'merge',
    title: 'Bổ sung số liệu sẵn có',
    desc: 'Quét mọi Page, GIỮ reel / bài viết đã có, chỉ thêm mục mới và cập nhật số liệu đọc được. Không xoá gì.',
  },
  {
    value: 'replace',
    title: 'Ghi đè',
    desc: 'Quét mọi Page và GHI ĐÈ số liệu ngày này bằng kết quả mới (web tự sao lưu trước, khôi phục được ở "Bản sao lưu").',
  },
];

/**
 * v1.2.1 - "Quét lại ngày" khi ngày đó ĐÃ CÓ số liệu: hỏi chắc chắn chưa + chọn Ghi đè / Bổ sung / Chỉ Page còn thiếu.
 * Ngày chưa có số liệu nào: chỉ hỏi xác nhận như cũ.
 */
export default function RescanDayModal({
  date,
  open,
  loading,
  onCancel,
  onConfirm,
}: {
  date: string;
  open: boolean;
  loading?: boolean;
  onCancel: () => void;
  onConfirm: (write: BotScanWrite) => void;
}) {
  const preview = useQuery({
    queryKey: ['fanpage-kpi', 'scan-preview', date],
    queryFn: () => fanpageKpiApi.getBotScanPreview(date),
    enabled: open,
    staleTime: 0,
  });
  const p = preview.data;
  const hasData = !!p && p.final + p.provisional > 0;
  const allFinal = !!p && p.notFinal === 0;
  const [choice, setChoice] = useState<BotScanWrite | null>(null);
  const write: BotScanWrite = choice ?? (allFinal ? 'merge' : 'missing');

  return (
    <Modal
      open={open}
      title={`Quét lại ngày KPI ${dmy(date, true)}?`}
      onCancel={onCancel}
      destroyOnHidden
      footer={[
        <Button key="c" onClick={onCancel}>
          Huỷ
        </Button>,
        <Button
          key="ok"
          type="primary"
          danger={hasData && write === 'replace'}
          loading={loading}
          disabled={preview.isLoading || (hasData && write === 'missing' && allFinal)}
          onClick={() => onConfirm(hasData ? write : 'replace')}
        >
          {!hasData ? 'Quét' : write === 'replace' ? 'Ghi đè' : write === 'merge' ? 'Bổ sung' : `Quét ${p?.notFinal ?? ''} Page còn thiếu`}
        </Button>,
      ]}
    >
      {preview.isLoading ? (
        <div style={{ padding: 24, textAlign: 'center' }}>
          <Spin />
        </div>
      ) : preview.isError || !p ? (
        <Alert type="warning" showIcon title="Không kiểm tra được số liệu đang có của ngày này - bot sẽ GHI ĐÈ như cũ nếu bấm Quét." />
      ) : !hasData ? (
        <Text>Ngày này chưa có số liệu nào. Bot quét {p.total} Page và ghi số liệu mới.</Text>
      ) : (
        <Space orientation="vertical" style={{ width: '100%' }} size={12}>
          <Alert
            type={allFinal ? 'warning' : 'info'}
            showIcon
            title={`Ngày này ĐÃ CÓ số liệu: ${p.final}/${p.total} Page đã chốt${p.provisional ? `, ${p.provisional} Page tạm tính` : ''}${p.missing ? `, ${p.missing} Page chưa có` : ''}`}
            description={
              <>
                {p.lastScannedAt ? <div>Quét lần cuối: {vnClock(p.lastScannedAt, true)}.</div> : null}
                {p.notFinal ? (
                  <div>
                    Page chưa chốt: {p.notFinalPages.join(', ')}
                    {p.notFinal > p.notFinalPages.length ? ` (+${p.notFinal - p.notFinalPages.length})` : ''}.
                  </div>
                ) : (
                  <div>Mọi Page đã có số liệu chốt - thường KHÔNG cần quét lại.</div>
                )}
              </>
            }
          />
          <Radio.Group value={write} onChange={(e) => setChoice(e.target.value as BotScanWrite)} style={{ width: '100%' }}>
            <Space orientation="vertical" style={{ width: '100%' }}>
              {OPTIONS.map((o) => (
                <Radio key={o.value} value={o.value} disabled={o.value === 'missing' && allFinal}>
                  <Text strong>
                    {o.title}
                    {o.value === 'missing' ? ` (${p.notFinal} Page)` : ''}
                  </Text>
                  <div>
                    <Text type="secondary" style={{ fontSize: 12 }}>
                      {o.desc}
                    </Text>
                  </div>
                </Radio>
              ))}
            </Space>
          </Radio.Group>
        </Space>
      )}
    </Modal>
  );
}
