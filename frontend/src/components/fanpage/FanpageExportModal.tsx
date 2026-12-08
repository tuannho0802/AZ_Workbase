'use client';

import { useState } from 'react';
import { App, DatePicker, Modal, Radio, Space, Tooltip, Typography } from 'antd';
import { Tag } from '@/components/common/ThemedTag';
import { BarChartOutlined, FileExcelOutlined, TableOutlined } from '@ant-design/icons';
import dayjs, { type Dayjs } from 'dayjs';
import { fanpageExportApi, type FanpageExportMode, type FanpageExportParams } from '@/lib/api/fanpage-export.api';
import { disabledStatsDate, rangePickerPresets, spanDays, STATS_FMT, STATS_MAX_DAYS } from '@/lib/utils/fanpageStatsRange';
import { toastApiError } from '@/lib/utils/error-message.util';

const { Text } = Typography;
const { RangePicker } = DatePicker;

interface Props {
    open: boolean;
    onClose: () => void;
    /** Có quyền xem Thống kê -> mới chọn được "Thống kê" / "Cả 2". */
    canStats: boolean;
    defaultMode: FanpageExportMode;
    /** Kỳ mặc định (thường = kỳ đang xem ở tab Thống kê). */
    defaultRange: { from: string; to: string };
    /** Bộ lọc Page đang áp dụng (không gồm kỳ / kiểu xuất). */
    filters: Omit<FanpageExportParams, 'from' | 'to' | 'mode'>;
    /** Nhãn bộ lọc đang áp dụng để người dùng thấy trước khi xuất. */
    filterLabels: string[];
}

const MODES: Array<{ value: FanpageExportMode; icon: React.ReactNode; title: string; desc: string; stats: boolean }> = [
    { value: 'table', icon: <TableOutlined />, title: 'Danh sách', desc: 'Page, Bài đăng, Số liệu, Khách & Tiền nạp (như trước)', stats: false },
    { value: 'stats', icon: <BarChartOutlined />, title: 'Thống kê', desc: 'Tổng quan kỳ, phân bổ, chi tiết từng Page, kèm biểu đồ', stats: true },
    { value: 'both', icon: <FileExcelOutlined />, title: 'Cả 2 (1 file)', desc: 'Sheet "Thống kê" đứng đầu, sau đó các sheet danh sách', stats: true },
];

/**
 * Hộp xuất Excel Fanpage: chọn kiểu xuất + khoảng ngày. Bộ lọc Page lấy đúng bộ lọc đang áp dụng trên trang.
 * Thống kê: kỳ bắt buộc, tối đa 366 ngày. Danh sách: bỏ trống kỳ = xuất toàn bộ bài đăng / số liệu.
 * Mở lại hộp là dựng mới (destroyOnHidden) nên state lấy lại từ props mặc định.
 */
export function FanpageExportModal({ open, onClose, canStats, defaultMode, defaultRange, filters, filterLabels }: Props) {
    const { message } = App.useApp();
    const [mode, setMode] = useState<FanpageExportMode>(canStats ? defaultMode : 'table');
    const [range, setRange] = useState<[Dayjs, Dayjs] | null>([dayjs(defaultRange.from), dayjs(defaultRange.to)]);
    const [pickerFrom, setPickerFrom] = useState<Dayjs | null>(null);
    const [exporting, setExporting] = useState(false);

    const needsRange = mode !== 'table';
    const days = range ? spanDays(range[0].format(STATS_FMT), range[1].format(STATS_FMT)) : 0;
    const error = needsRange && !range ? 'Chọn khoảng ngày để xuất Thống kê' : needsRange && days > STATS_MAX_DAYS ? `Thống kê tối đa ${STATS_MAX_DAYS} ngày` : null;

    const submit = async () => {
        if (error) return;
        setExporting(true);
        try {
            const filename = await fanpageExportApi.exportExcel({
                ...filters,
                mode,
                ...(range ? { from: range[0].format(STATS_FMT), to: range[1].format(STATS_FMT) } : {}),
            });
            message.success(`Đã xuất ${filename}`);
            onClose();
        } catch (err) {
            toastApiError(message, err, 'Không thể xuất Excel');
        } finally {
            setExporting(false);
        }
    };

    return (
        <Modal
            open={open}
            title="Xuất Excel Fanpage"
            okText="Xuất Excel"
            cancelText="Huỷ"
            onOk={submit}
            onCancel={onClose}
            confirmLoading={exporting}
            okButtonProps={{ disabled: !!error }}
            destroyOnHidden
            width={520}
        >
            <Space orientation="vertical" size="middle" style={{ width: '100%' }}>
                <div>
                    <Text strong>Kiểu xuất</Text>
                    <Radio.Group value={mode} onChange={(e) => setMode(e.target.value)} style={{ width: '100%', marginTop: 8 }}>
                        <Space orientation="vertical" style={{ width: '100%' }}>
                            {MODES.map((m) => {
                                const disabled = m.stats && !canStats;
                                const radio = (
                                    <Radio key={m.value} value={m.value} disabled={disabled}>
                                        <Space size={6}>
                                            {m.icon}
                                            <Text strong={mode === m.value} disabled={disabled}>
                                                {m.title}
                                            </Text>
                                        </Space>
                                        <div>
                                            <Text type="secondary" style={{ fontSize: 12 }}>
                                                {m.desc}
                                            </Text>
                                        </div>
                                    </Radio>
                                );
                                return disabled ? (
                                    <Tooltip key={m.value} title="Bạn chưa có quyền xem Thống kê Fanpage">
                                        {radio}
                                    </Tooltip>
                                ) : (
                                    radio
                                );
                            })}
                        </Space>
                    </Radio.Group>
                </div>

                <div>
                    <Text strong>Khoảng ngày</Text>
                    <RangePicker
                        style={{ width: '100%', marginTop: 8 }}
                        format="DD/MM/YYYY"
                        allowClear={!needsRange}
                        value={range}
                        presets={rangePickerPresets()}
                        disabledDate={(d) => disabledStatsDate(d, needsRange ? pickerFrom : null)}
                        onCalendarChange={(v) => setPickerFrom(v?.[0] ?? null)}
                        onOpenChange={(o) => !o && setPickerFrom(null)}
                        onChange={(v) => setRange(v?.[0] && v[1] ? [v[0], v[1]] : null)}
                        placeholder={['Từ ngày', 'Đến ngày']}
                    />
                    <Text type={error ? 'danger' : 'secondary'} style={{ fontSize: 12 }}>
                        {error ??
                            (range
                                ? `${days} ngày · ${mode === 'table' ? 'lọc bài đăng / số liệu / khách theo ngày' : 'so với kỳ trước cùng độ dài'}`
                                : 'Bỏ trống = toàn bộ dữ liệu')}
                    </Text>
                </div>

                <div>
                    <Text strong>Bộ lọc đang áp dụng</Text>
                    <div style={{ marginTop: 8 }}>
                        {filterLabels.length ? (
                            filterLabels.map((l) => (
                                <Tag key={l} style={{ marginBottom: 4 }}>
                                    {l}
                                </Tag>
                            ))
                        ) : (
                            <Text type="secondary">Không có - xuất tất cả Page trong phạm vi của bạn</Text>
                        )}
                    </div>
                </div>
            </Space>
        </Modal>
    );
}
