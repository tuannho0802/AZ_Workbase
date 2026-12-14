'use client';

import { useMemo, useState } from 'react';
import { Alert, Button, Checkbox, Empty, Select, Skeleton, Space, Table, Typography } from 'antd';
import type { ColumnsType } from 'antd/es/table';
import { LeftOutlined, RightOutlined } from '@ant-design/icons';
import { Tag } from '@/components/common/ThemedTag';
import { useEconomicCalendar } from '@/lib/hooks/useMarketNews';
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

export function EconomicCalendar() {
  const [weekOffset, setWeekOffset] = useState(0);
  const [impacts, setImpacts] = useState<EventImpact[]>(['high', 'medium', 'low', 'holiday']);
  const [currencies, setCurrencies] = useState<string[]>([]);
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
        <Space wrap>
          <Checkbox.Group options={IMPACT_OPTIONS} value={impacts} onChange={(v) => setImpacts(v as EventImpact[])} />
          <Select
            mode="multiple"
            allowClear
            placeholder="Tất cả tiền tệ"
            style={{ minWidth: 200 }}
            value={currencies}
            onChange={setCurrencies}
            options={CALENDAR_CURRENCIES.map((c) => ({ value: c, label: c }))}
            maxTagCount="responsive"
          />
        </Space>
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
              <Table<EconomicEvent> rowKey="id" size="small" columns={columns} dataSource={g.events} pagination={false} scroll={{ x: 760 }} />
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
