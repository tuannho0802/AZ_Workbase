'use client';

import { Button, Popover, Space, Tooltip, Typography } from 'antd';
import { InfoCircleOutlined } from '@ant-design/icons';
import { Tag } from '@/components/common/ThemedTag';
import type { KpiExempt, PageLifecycleInfo } from '@/lib/api/fanpage-kpi.api';

const { Text } = Typography;

/** Nhãn trạng thái vòng đời Page - dùng chung Báo cáo KPI + trang Fanpage. 1 nhãn ngắn, lý do ở tooltip. */
export const LIFECYCLE: Record<PageLifecycleInfo['status'], { label: string; color?: string; tip: string }> = {
  active: { label: 'Hoạt động', color: 'success', tip: 'Page đăng reel đều.' },
  starting: { label: 'Đang khởi động', color: 'blue', tip: 'Chưa đủ 7 ngày kể từ reel đầu tiên - chưa chấm KPI.' },
  silent: { label: 'Im lặng', color: 'warning', tip: 'Quá 7 ngày không có clip nào.' },
  no_reels: { label: 'Chưa có reel', tip: 'Page chưa đăng reel / video nào - bot không kéo bù, không chấm KPI.' },
  suspect_hidden: { label: 'Nghi bị ẩn', color: 'error', tip: 'Page có clip gần đây nhưng bot không thấy video nào nhiều lượt liền - kiểm tra link Page, Page bị ẩn / khoá.' },
};

/** Lý do không chấm KPI 1 ngày của 1 Page. */
export const EXEMPT: Record<KpiExempt, { label: string; color?: string }> = {
  day_off: { label: 'Ngày nghỉ' },
  no_reels: { label: 'Chưa có reel' },
  before_first_reel: { label: 'Trước reel đầu tiên' },
  starting: { label: 'Đang khởi động', color: 'blue' },
  suspect_hidden: { label: 'Nghi bị ẩn', color: 'error' },
};

const vnDate = (iso?: string) => (iso ? iso.slice(0, 10).split('-').reverse().slice(0, 2).join('/') : '');

/** Nhãn vòng đời (ẩn khi "Hoạt động" trừ khi `showActive`). Gợi ý "Nên đổi Tình trạng → Ngưng hoạt động" ở tooltip. */
export function LifecycleTag({ lc, showActive = false }: { lc?: PageLifecycleInfo | null; showActive?: boolean }) {
  if (!lc || (lc.status === 'active' && !showActive)) return null;
  const m = LIFECYCLE[lc.status];
  const since = lc.since ? ` (từ ${vnDate(lc.since)})` : '';
  return (
    <Tooltip
      title={
        <>
          {m.tip}
          {since}
          {lc.suggestInactive && <div style={{ marginTop: 4 }}>Gợi ý: đổi Tình trạng Page sang &quot;Ngưng hoạt động&quot; ở trang Fanpage.</div>}
        </>
      }
    >
      <Tag color={m.color} style={{ marginInlineEnd: 0 }}>
        {m.label}
        {lc.suggestInactive ? ' ⚠' : ''}
      </Tag>
    </Tooltip>
  );
}

const LEGEND: Array<{ tag: React.ReactNode; text: string }> = [
  { tag: <Tag color="success">Đạt</Tag>, text: 'Đủ số clip tối thiểu, mỗi clip đủ view.' },
  { tag: <Tag color="error">Chưa đạt</Tag>, text: 'Chưa đủ clip hoặc clip chưa đủ view.' },
  { tag: <Tag color="warning">tạm</Tag>, text: 'Tạm tính: ngày chưa kết thúc (trước 9:00 hôm sau), số còn tăng.' },
  { tag: <Tag>Chưa tính</Tag>, text: 'Bot chưa quét Page này ngày đó.' },
  { tag: <Tag>Ngày nghỉ</Tag>, text: 'Ngoài "Ngày áp KPI" (Cài đặt KPI) - vẫn ghi số liệu, không chấm KPI.' },
  { tag: <Tag color="blue">Đang khởi động</Tag>, text: 'Chưa đủ 7 ngày từ reel đầu tiên - chưa chấm KPI.' },
  { tag: <Tag>Chưa có reel</Tag>, text: 'Page chưa đăng reel nào; ngày trước reel đầu tiên cũng không chấm KPI.' },
  { tag: <Tag color="warning">Im lặng</Tag>, text: 'Quá 7 ngày không có clip (vẫn chấm KPI = Chưa đạt).' },
  { tag: <Tag color="error">Nghi bị ẩn</Tag>, text: 'Có clip gần đây mà bot không thấy video nào nhiều lượt - kiểm tra Page.' },
];

/** Nút ⓘ "Chú thích": giải thích mọi nhãn trong 1 chỗ (thay cho các đoạn chữ dài trên trang). */
export function KpiLegend() {
  return (
    <Popover
      trigger="click"
      placement="bottomLeft"
      title="Chú thích nhãn"
      content={
        <Space orientation="vertical" size={6} style={{ maxWidth: 380 }}>
          {LEGEND.map((l, i) => (
            <div key={i} style={{ display: 'flex', gap: 8, alignItems: 'flex-start' }}>
              <span style={{ flex: '0 0 auto' }}>{l.tag}</span>
              <Text style={{ fontSize: 12 }}>{l.text}</Text>
            </div>
          ))}
          <Text type="secondary" style={{ fontSize: 12 }}>
            Rê chuột lên một nhãn để xem lý do cụ thể. &quot;Page đạt KPI&quot; chỉ tính các Page có chấm KPI ngày đó.
          </Text>
        </Space>
      }
    >
      <Button size="small" type="text" icon={<InfoCircleOutlined />}>
        Chú thích
      </Button>
    </Popover>
  );
}
