'use client';

import { useState } from 'react';
import { App, DatePicker, Modal, Space, Typography } from 'antd';
import dayjs, { type Dayjs } from 'dayjs';
import { fanpageKpiApi } from '@/lib/api/fanpage-kpi.api';
import { getApiErrorMessage, hasGlobalErrorToast } from '@/lib/utils/error-message.util';

const { RangePicker } = DatePicker;
const { Text } = Typography;

/** Tối đa 31 ngày KPI / lần xuất (khớp BE `KPI_EXPORT_MAX_DAYS`). */
export const KPI_EXPORT_MAX_DAYS = 31;

/** Khoảng mặc định: 7 ngày KPI kết thúc ở ngày đang xem. */
export function defaultExportRange(endDate?: string): [Dayjs, Dayjs] {
  const end = endDate ? dayjs(endDate) : dayjs();
  return [end.subtract(6, 'day'), end];
}

/** Xuất Excel Báo cáo KPI Fanpage theo khoảng ngày: sheet "Theo ngày" (từng Page x ngày) + "Theo Page" (gộp kỳ). */
export default function KpiExportModal({ open, onClose, endDate }: { open: boolean; onClose: () => void; endDate?: string }) {
  const { message } = App.useApp();
  const [range, setRange] = useState<[Dayjs, Dayjs]>(() => defaultExportRange(endDate));
  const [loading, setLoading] = useState(false);

  const days = range[1].diff(range[0], 'day') + 1;
  const tooLong = days > KPI_EXPORT_MAX_DAYS;

  const submit = async () => {
    setLoading(true);
    try {
      const file = await fanpageKpiApi.exportReport(range[0].format('YYYY-MM-DD'), range[1].format('YYYY-MM-DD'));
      message.success(`Đã tải ${file}`);
      onClose();
    } catch (e) {
      if (!hasGlobalErrorToast(e)) message.error(getApiErrorMessage(e, 'Xuất Excel thất bại'));
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal
      open={open}
      onCancel={onClose}
      onOk={submit}
      okText="Xuất Excel"
      cancelText="Đóng"
      confirmLoading={loading}
      okButtonProps={{ disabled: tooLong }}
      title="Xuất Excel Báo cáo KPI Fanpage"
      destroyOnHidden
      // Mỗi lần mở: khoảng mặc định theo ngày đang xem.
      afterOpenChange={(o) => o && setRange(defaultExportRange(endDate))}
    >
      <Space orientation="vertical" style={{ width: '100%' }}>
        <Text>Chọn khoảng ngày KPI (tối đa {KPI_EXPORT_MAX_DAYS} ngày):</Text>
        <RangePicker
          value={range}
          format="DD/MM/YYYY"
          allowClear={false}
          disabledDate={(d) => d.isAfter(dayjs(), 'day')}
          onChange={(v) => v?.[0] && v[1] && setRange([v[0], v[1]])}
          style={{ width: '100%' }}
        />
        {tooLong ? (
          <Text type="danger">Khoảng {days} ngày quá dài, chọn tối đa {KPI_EXPORT_MAX_DAYS} ngày.</Text>
        ) : (
          <Text type="secondary" style={{ fontSize: 12 }}>
            File có 2 sheet: <b>Theo ngày</b> (từng Page từng ngày: clip, số bài viết, lượt xem, tương tác, follower, Đạt / Chưa đạt, đã chốt / tạm
            tính, lúc bot quét) và <b>Theo Page</b> (gộp {days} ngày: số ngày đạt KPI, tỷ lệ đạt, tổng clip / bài viết / lượt xem, follower đầu → cuối kỳ).
          </Text>
        )}
      </Space>
    </Modal>
  );
}
