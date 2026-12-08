'use client';

import { Button, DatePicker, Space, Tooltip } from 'antd';
import { Tag } from '@/components/common/ThemedTag';
import { LeftOutlined, RightOutlined } from '@ant-design/icons';
import dayjs, { type Dayjs } from 'dayjs';
import type { FanpageKpiDates } from '@/lib/api/fanpage-kpi.api';
import { addDaysKpi, kpiDateBounds, stepKpiDate } from './kpi-format';
import { themeText } from '@/lib/user-settings/themed-colors';

const FMT = 'YYYY-MM-DD';

/**
 * Bộ lọc ngày của Báo cáo KPI Fanpage: xem TỪNG NGÀY KPI trong quá khứ.
 *  - Chỉ chọn được từ ngày CÓ dữ liệu đầu tiên tới ngày KPI hiện tại (ngày khác bị mờ).
 *  - Lịch đánh dấu ngày có dữ liệu: chấm xanh = đã chốt, chấm cam = tạm tính.
 *  - Nút ‹ › lùi / tiến 1 ngày; nút nhanh "Hôm qua" (ngày chốt gần nhất) và "Hôm nay" (đang diễn ra).
 */
export default function KpiDateFilter({
  info,
  value,
  onChange,
  loading,
}: {
  info?: FanpageKpiDates;
  value?: string;
  onChange: (date: string) => void;
  loading?: boolean;
}) {
  if (!info) return <DatePicker disabled placeholder="Đang tải ngày..." style={{ width: 170 }} />;
  const bounds = kpiDateBounds(info);
  const byDate = new Map(info.dates.map((d) => [d.date, d.isFinal]));
  const current = value ?? bounds.max;
  const prev = stepKpiDate(current, -1, bounds);
  const next = stepKpiDate(current, 1, bounds);
  const yesterday = addDaysKpi(bounds.max, -1);
  // Ngày chưa có lượt quét nào (kể cả ngày đang diễn ra trước lượt tối) -> "Chưa tính", không gọi là "Tạm tính".
  const status = byDate.has(current) ? (byDate.get(current) ? 'final' : 'provisional') : current === info.currentKpiDate ? 'current' : 'none';

  return (
    <Space wrap size={8}>
      <Space.Compact>
        <Tooltip title={prev ? 'Ngày trước' : 'Đây là ngày có dữ liệu đầu tiên'}>
          <Button icon={<LeftOutlined />} disabled={!prev || loading} onClick={() => prev && onChange(prev)} aria-label="Ngày trước" />
        </Tooltip>
        <DatePicker
          allowClear={false}
          format="DD/MM/YYYY"
          style={{ width: 140 }}
          value={dayjs(current, FMT)}
          disabledDate={(d: Dayjs) => {
            const s = d.format(FMT);
            return s < bounds.min || s > bounds.max;
          }}
          onChange={(d) => d && onChange(d.format(FMT))}
          cellRender={(d, cell) => {
            if (cell.type !== 'date' || typeof d === 'number' || typeof d === 'string') return cell.originNode;
            const s = d.format(FMT);
            const final = byDate.get(s);
            return (
              <div className="ant-picker-cell-inner" style={{ position: 'relative' }}>
                {d.date()}
                {final !== undefined && (
                  <span
                    aria-hidden
                    style={{
                      position: 'absolute',
                      left: '50%',
                      bottom: -3,
                      width: 4,
                      height: 4,
                      marginLeft: -2,
                      borderRadius: '50%',
                      background: final ? '#52c41a' : '#fa8c16',
                    }}
                  />
                )}
              </div>
            );
          }}
          renderExtraFooter={() => (
            <span style={{ fontSize: 12, color: themeText('rgba(0,0,0,0.45)') }}>
              Chấm xanh: đã chốt · chấm cam: tạm tính · chỉ chọn được từ {dayjs(bounds.min, FMT).format('DD/MM/YYYY')}
            </span>
          )}
        />
        <Tooltip title={next ? 'Ngày sau' : 'Đây là ngày KPI hiện tại'}>
          <Button icon={<RightOutlined />} disabled={!next || loading} onClick={() => next && onChange(next)} aria-label="Ngày sau" />
        </Tooltip>
      </Space.Compact>
      {yesterday >= bounds.min && (
        <Button onClick={() => onChange(yesterday)} disabled={current === yesterday}>
          Hôm qua
        </Button>
      )}
      <Button onClick={() => onChange(bounds.max)} disabled={current === bounds.max}>
        Hôm nay
      </Button>
      {status === 'final' && <Tag color="success">Đã chốt</Tag>}
      {status === 'provisional' && <Tag color="warning">Tạm tính</Tag>}
      {status === 'current' && <Tag color="processing">Đang diễn ra · chưa tính</Tag>}
      {status === 'none' && <Tag>Chưa tính</Tag>}
    </Space>
  );
}
