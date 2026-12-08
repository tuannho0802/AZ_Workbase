import dayjs, { type Dayjs } from 'dayjs';

/** Kỳ thống kê Fanpage: các mốc nhanh + tuỳ chọn. Trần 366 ngày, không chọn ngày tương lai (khớp BE `resolveStatsRange`). */
export type StatsPreset = '7' | '30' | '90' | '365' | 'this_month' | 'last_month' | 'custom';

export const STATS_MAX_DAYS = 366;
export const STATS_FMT = 'YYYY-MM-DD';

export const STATS_PRESET_OPTIONS: Array<{ value: Exclude<StatsPreset, 'custom'>; label: string }> = [
    { value: '7', label: '7 ngày' },
    { value: '30', label: '30 ngày' },
    { value: '90', label: '90 ngày' },
    { value: '365', label: '12 tháng' },
    { value: 'this_month', label: 'Tháng này' },
    { value: 'last_month', label: 'Tháng trước' },
];

export const isStatsPreset = (v: string | null | undefined): v is Exclude<StatsPreset, 'custom'> => STATS_PRESET_OPTIONS.some((o) => o.value === v);

/** Khoảng ngày [from, to] (YYYY-MM-DD) của 1 mốc nhanh tính tới hôm nay. */
export function presetRange(p: Exclude<StatsPreset, 'custom'>, today: Dayjs = dayjs()): { from: string; to: string } {
    const to = today.format(STATS_FMT);
    if (p === 'this_month') return { from: today.startOf('month').format(STATS_FMT), to };
    if (p === 'last_month') {
        const m = today.subtract(1, 'month');
        return { from: m.startOf('month').format(STATS_FMT), to: m.endOf('month').format(STATS_FMT) };
    }
    return { from: today.subtract(Number(p) - 1, 'day').format(STATS_FMT), to };
}

/** Mốc nhanh cho antd RangePicker (`presets`). */
export function rangePickerPresets(today: Dayjs = dayjs()): Array<{ label: string; value: [Dayjs, Dayjs] }> {
    return STATS_PRESET_OPTIONS.map((o) => {
        const r = presetRange(o.value, today);
        return { label: o.label, value: [dayjs(r.from), dayjs(r.to)] as [Dayjs, Dayjs] };
    });
}

/** Ngày không cho chọn: tương lai, hoặc làm kỳ dài quá trần khi đã chọn 1 đầu. */
export function disabledStatsDate(current: Dayjs, from?: Dayjs | null): boolean {
    if (current.isAfter(dayjs(), 'day')) return true;
    if (from && Math.abs(current.diff(from, 'day')) >= STATS_MAX_DAYS) return true;
    return false;
}

/** Số ngày (gồm cả 2 đầu). */
export const spanDays = (from: string, to: string): number => dayjs(to).diff(dayjs(from), 'day') + 1;

export const fmtShort = (ymd: string): string => dayjs(ymd).format('DD/MM/YYYY');
