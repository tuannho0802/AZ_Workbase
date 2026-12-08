'use client';

import { useState } from 'react';
import { Modal, Segmented, Space, Table, Tooltip, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { Tag } from '@/components/common/ThemedTag';
import type { KpiPagesMissing } from '@/lib/api/fanpage-kpi.api';
import { dmy, vnClock } from './kpi-format';
import { KpiPageLink } from './KpiPageLink';

const { Text } = Typography;

type Row = {
  key: string;
  id: number;
  name: string;
  kind: 'gap' | 'new_page' | 'no_reels' | 'suspect_hidden';
  stuck: boolean;
  dates: string;
  note: string;
};
type Filter = 'all' | 'gap' | 'stuck' | 'new_page' | 'no_reels' | 'suspect_hidden';

/** Gộp các ngày liên tiếp: 01/12 → 03/12, 05/12. */
export function dateRuns(dates: string[] | undefined, first?: string | null, last?: string | null, count?: number): string {
  if (!dates?.length) return first ? `${dmy(first)}${last && last !== first ? ` → ${dmy(last)}` : ''}${count ? ` (${count} ngày)` : ''}` : '—';
  const next = (d: string) => new Date(Date.parse(`${d}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const runs: string[] = [];
  let start = dates[0];
  let prev = dates[0];
  for (const d of dates.slice(1)) {
    if (d === next(prev)) prev = d;
    else {
      runs.push(start === prev ? dmy(start) : `${dmy(start)} → ${dmy(prev)}`);
      start = prev = d;
    }
  }
  runs.push(start === prev ? dmy(start) : `${dmy(start)} → ${dmy(prev)}`);
  return `${runs.join(', ')} (${dates.length} ngày)`;
}

/** Dòng cho bảng từ kết quả /pages/missing-data (backend cũ không phân loại -> coi như thiếu thật). */
export function missingRows(data: KpiPagesMissing | undefined): Row[] {
  if (!data) return [];
  const rows: Row[] = data.missing.map((p) => {
    const kind = p.category ?? 'gap';
    const note =
      p.status === 'stuck'
        ? `Bot báo lỗi: ${p.reason ?? ''}`
        : kind === 'new_page'
          ? p.estimatedStart
            ? `Reel đầu tiên trong Workbase ngày ${dmy(p.estimatedStart)} - các ngày trước đó có thể Page chưa đăng gì. Bot tự xác nhận khi quét.`
            : 'Page mới, chưa có ngày đã chốt nào - bot tự kéo số liệu khi rảnh.'
          : 'Page đã có số liệu nhưng lỡ những ngày này - bot tự bù khi rảnh.';
    return {
      key: `m${p.id}`,
      id: p.id,
      name: p.name,
      kind,
      stuck: p.status === 'stuck',
      dates: dateRuns(p.missingDates, p.firstMissing, p.lastMissing, p.missingDays),
      note: p.firstReelDate ? `${note} Reel đầu tiên ${dmy(p.firstReelDate)}.` : note,
    };
  });
  for (const n of data.noReels ?? [])
    rows.push({
      key: `n${n.id}`,
      id: n.id,
      name: n.name,
      kind: 'no_reels',
      stuck: false,
      dates: '—',
      note: `Chưa đăng reel / video nào (từ ${vnClock(n.since, true)}). Bot bỏ qua kéo bù và lượt sáng, lượt tối kiểm tra lại.`,
    });
  for (const n of data.suspectHidden ?? [])
    rows.push({
      key: `h${n.id}`,
      id: n.id,
      name: n.name,
      kind: 'suspect_hidden',
      stuck: false,
      dates: '—',
      note: `Có clip gần đây nhưng bot không thấy video nào nhiều lượt liền (từ ${vnClock(n.since, true)}). Mở Page kiểm tra link / Page bị ẩn, khoá.`,
    });
  // Nghi bị ẩn + kẹt trước, rồi thiếu thật, Page mới, chưa có reel.
  const order = (r: Row) => (r.kind === 'suspect_hidden' ? 0 : r.stuck ? 1 : r.kind === 'gap' ? 2 : r.kind === 'new_page' ? 3 : 4);
  return rows.sort((a, b) => order(a) - order(b) || a.name.localeCompare(b.name, 'vi'));
}

const KIND: Record<Row['kind'], { label: string; color?: string; tip: string }> = {
  gap: { label: 'Thiếu ngày', color: 'warning', tip: 'Page đã có số liệu nhưng lỡ ngày - thiếu thật, cần bù.' },
  new_page: { label: 'Page mới', color: 'blue', tip: 'Page mới / reel đầu tiên mới hơn lịch sử chung - ngày trước đó thường không có reel, không phải lỗi.' },
  no_reels: { label: 'Chưa có reel', tip: 'Page chưa đăng reel / video nào - bot bỏ qua kéo bù.' },
  suspect_hidden: { label: 'Nghi bị ẩn', color: 'error', tip: 'Có clip gần đây mà bot không thấy video nào - tạm không kéo bù, không chấm KPI.' },
};

/** Kiểm tra Page còn thiếu số liệu: phân loại thiếu thật / Page mới / chưa có reel / kẹt, xem ngày thiếu và lý do. */
export default function PagesMissingModal({ open, onClose, data }: { open: boolean; onClose: () => void; data?: KpiPagesMissing }) {
  const [filter, setFilter] = useState<Filter>('all');
  const rows = missingRows(data);
  const count = (f: Filter) => rows.filter((r) => match(r, f)).length;
  const shown = rows.filter((r) => match(r, filter));
  const columns: ColumnsType<Row> = [
    { title: 'Page', dataIndex: 'name', width: 200, render: (name: string, r) => <KpiPageLink id={r.id} name={name} /> },
    {
      title: 'Loại',
      width: 150,
      render: (_, r) => (
        <Space size={4} wrap>
          <Tooltip title={KIND[r.kind].tip}>
            <Tag color={KIND[r.kind].color} style={{ marginInlineEnd: 0 }}>{KIND[r.kind].label}</Tag>
          </Tooltip>
          {r.stuck && <Tag color="error" style={{ marginInlineEnd: 0 }}>Kẹt</Tag>}
        </Space>
      ),
    },
    { title: 'Ngày thiếu', dataIndex: 'dates', width: 220 },
    { title: 'Ghi chú', dataIndex: 'note', render: (v: string, r) => <Text type={r.stuck ? 'danger' : 'secondary'} style={{ fontSize: 12 }}>{v}</Text> },
  ];
  return (
    <Modal open={open} onCancel={onClose} footer={null} width={960} title="Kiểm tra Page thiếu số liệu" destroyOnHidden>
      <Space orientation="vertical" style={{ width: '100%' }}>
        {data?.anchor && data.reference && (
          <Text type="secondary">
            Khung so sánh: {dmy(data.anchor)} → {dmy(data.reference)} (ngày đã chốt cũ nhất → mới nhất trong Workbase), {data.total} Page.
          </Text>
        )}
        <Segmented
          value={filter}
          onChange={(v) => setFilter(v as Filter)}
          options={[
            { value: 'all', label: `Tất cả (${count('all')})` },
            { value: 'stuck', label: `Kẹt (${count('stuck')})` },
            { value: 'gap', label: `Thiếu ngày (${count('gap')})` },
            { value: 'new_page', label: `Page mới (${count('new_page')})` },
            { value: 'no_reels', label: `Chưa có reel (${count('no_reels')})` },
            { value: 'suspect_hidden', label: `Nghi bị ẩn (${count('suspect_hidden')})` },
          ]}
        />
        <Table<Row> size="small" rowKey="key" columns={columns} dataSource={shown} pagination={shown.length > 20 ? { pageSize: 20 } : false} scroll={{ x: 760 }} />
      </Space>
    </Modal>
  );
}

function match(r: Row, f: Filter): boolean {
  if (f === 'all') return true;
  if (f === 'stuck') return r.stuck;
  return r.kind === f;
}
