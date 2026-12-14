'use client';

import { useMemo, useState } from 'react';
import { Alert, Button, Checkbox, Empty, Select, Skeleton, Space, Table, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { LeftOutlined, RightOutlined } from '@ant-design/icons';
import { Tag } from '@/components/common/ThemedTag';
import { useEconomicCalendar } from '@/lib/hooks/useMarketNews';
import { useIsMobile } from '@/lib/hooks/useIsMobile';
import type { EconomicEvent, EventImpact } from '@/lib/api/market-news.api';
import { addDays, CALENDAR_CURRENCIES, groupEventsByVnDay, IMPACT_META, vnShortDate, vnTime, weekStartVn } from '@/lib/market-news/market-news.util';

const IMPACT_OPTIONS = (['high', 'medium', 'low', 'holiday'] as EventImpact[]).map((v) => ({ value: v, label: IMPACT_META[v].label }));

const columns: ColumnsType<EconomicEvent> = [
  { title: 'Giờ (VN)', key: 'time', width: 90, render: (_, e) => (e.allDay ? 'Cả ngày' : vnTime(e.eventAt)) },
  {
    title: 'Tiền tệ',
    key: 'cur',
    width: 110,
    render: (_, e) => (
      <span title={e.currencyLabel}>
        <b>{e.currency}</b> <Typography.Text type="secondary" style={{ fontSize: 12 }}>{e.currencyLabel !== e.currency ? e.currencyLabel : ''}</Typography.Text>
      </span>
    ),
  },
  {
    title: 'Mức độ',
    key: 'impact',
    width: 110,
    render: (_, e) => <Tag color={IMPACT_META[e.impact]?.color}>{IMPACT_META[e.impact]?.label ?? e.impact}</Tag>,
  },
  {
    title: 'Sự kiện',
    key: 'title',
    render: (_, e) => (
      <div>
        <div style={{ fontWeight: e.impact === 'high' ? 600 : 400 }}>{e.titleVi ?? e.title}</div>
        {e.titleVi && <Typography.Text type="secondary" style={{ fontSize: 12 }}>{e.title}</Typography.Text>}
      </div>
    ),
  },
  { title: 'Thực tế', dataIndex: 'actual', width: 90, render: (v: string | null) => v ?? '—' },
  { title: 'Dự báo', dataIndex: 'forecast', width: 90, render: (v: string | null) => v ?? '—' },
  { title: 'Trước đó', dataIndex: 'previous', width: 90, render: (v: string | null) => v ?? '—' },
];

/** Mobile: thẻ gọn thay cho bảng 7 cột (bảng phải cuộn ngang 760px trên màn hẹp). */
function MobileEventList({ events }: { events: EconomicEvent[] }) {
  return (
    <div>
      {events.map((e) => (
        <div key={e.id} style={{ padding: '10px 0', borderBottom: '1px solid var(--ant-color-split, rgba(5,5,5,0.06))' }}>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <b style={{ minWidth: 44 }}>{e.allDay ? 'Cả ngày' : vnTime(e.eventAt)}</b>
            <span>
              <b>{e.currency}</b> <Typography.Text type="secondary" style={{ fontSize: 12 }}>{e.currencyLabel !== e.currency ? e.currencyLabel : ''}</Typography.Text>
            </span>
            <Tag color={IMPACT_META[e.impact]?.color} style={{ marginInlineEnd: 0 }}>{IMPACT_META[e.impact]?.label ?? e.impact}</Tag>
          </div>
          <div style={{ marginTop: 4, fontWeight: e.impact === 'high' ? 600 : 400 }}>{e.titleVi ?? e.title}</div>
          {e.titleVi && <Typography.Text type="secondary" style={{ fontSize: 12 }}>{e.title}</Typography.Text>}
          <div style={{ marginTop: 4, fontSize: 12 }}>
            <Typography.Text type="secondary">Thực tế:</Typography.Text> {e.actual ?? '—'} · <Typography.Text type="secondary">Dự báo:</Typography.Text> {e.forecast ?? '—'} ·{' '}
            <Typography.Text type="secondary">Trước:</Typography.Text> {e.previous ?? '—'}
          </div>
        </div>
      ))}
    </div>
  );
}

export function EconomicCalendar({
  impacts,
  currencies,
  onChange,
}: {
  impacts: EventImpact[];
  currencies: string[];
  onChange: (patch: { calendarImpacts?: EventImpact[]; calendarCurrencies?: string[] }) => void;
}) {
  const isMobile = useIsMobile();
  const [weekOffset, setWeekOffset] = useState(0);
  const setImpacts = (v: EventImpact[]) => onChange({ calendarImpacts: v });
  const setCurrencies = (v: string[]) => onChange({ calendarCurrencies: v });
  const from = useMemo(() => weekStartVn(new Date(), weekOffset), [weekOffset]);
  const to = addDays(from, 7);
  const noImpact = impacts.length === 0;
  const { data, isLoading, isError, isFetching } = useEconomicCalendar(
    {
      from: from.toISOString(),
      to: to.toISOString(),
      impacts: impacts.length === IMPACT_OPTIONS.length ? undefined : impacts.join(','),
      currencies: currencies.length ? currencies.join(',') : undefined,
    },
    !noImpact,
  );
  const groups = useMemo(() => groupEventsByVnDay(data?.events ?? []), [data]);

  return (
    <Space orientation="vertical" size={12} style={{ width: '100%' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', justifyContent: 'space-between' }}>
        <Space wrap>
          <Button icon={<LeftOutlined />} onClick={() => setWeekOffset((w) => w - 1)} aria-label="Tuần trước" />
          <Button onClick={() => setWeekOffset(0)} type={weekOffset === 0 ? 'primary' : 'default'}>
            Tuần này
          </Button>
          <Button icon={<RightOutlined />} onClick={() => setWeekOffset((w) => w + 1)} aria-label="Tuần sau" />
          <Typography.Text type="secondary">
            {vnShortDate(from)} – {vnShortDate(addDays(to, -1))}
          </Typography.Text>
        </Space>
        {/* Không bọc Space: ô Space co theo nội dung -> ô chọn tiền tệ bị bóp còn ~30px trên mobile. */}
        <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', width: isMobile ? '100%' : undefined }}>
          <Checkbox.Group options={IMPACT_OPTIONS} value={impacts} onChange={(v) => setImpacts(v as EventImpact[])} />
          <Select
            mode="multiple"
            allowClear
            placeholder="Tất cả tiền tệ"
            style={isMobile ? { width: '100%' } : { minWidth: 220 }}
            value={currencies}
            onChange={setCurrencies}
            options={CALENDAR_CURRENCIES.map((c) => ({ value: c, label: c }))}
            maxTagCount="responsive"
          />
        </div>
      </div>
      {isError ? (
        <Alert type="error" showIcon title="Không tải được lịch kinh tế" />
      ) : isLoading && !noImpact ? (
        <Skeleton active paragraph={{ rows: 8 }} />
      ) : noImpact || !groups.length ? (
        <Empty
          description={
            noImpact
              ? 'Chọn ít nhất 1 mức độ ảnh hưởng'
              : weekOffset > 0
                ? 'Forex Factory chỉ công bố lịch của tuần hiện tại - lịch tuần sau sẽ có khi bước sang tuần mới'
                : 'Chưa có sự kiện trong tuần này'
          }
        />
      ) : (
        <div style={{ opacity: isFetching ? 0.6 : 1 }}>
          {groups.map((g) => (
            <div key={g.key} style={{ marginBottom: 16 }}>
              <Typography.Title level={5} style={{ margin: '0 0 8px' }}>
                {g.label} {g.isToday && <Tag color="blue">Hôm nay</Tag>}
              </Typography.Title>
              {isMobile ? (
                <MobileEventList events={g.events} />
              ) : (
                <Table<EconomicEvent> rowKey="id" size="small" columns={columns} dataSource={g.events} pagination={false} scroll={{ x: 760 }} />
              )}
            </div>
          ))}
        </div>
      )}
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        Nguồn: Forex Factory. Forex Factory không có bản tiếng Việt - tên các sự kiện phổ biến được dịch sẵn, sự kiện khác giữ tên gốc. Giờ hiển thị theo giờ Việt Nam.
      </Typography.Text>
    </Space>
  );
}
