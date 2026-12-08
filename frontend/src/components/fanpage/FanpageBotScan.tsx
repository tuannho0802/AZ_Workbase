'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Space, Tooltip, Typography } from 'antd';
import { Tag } from '@/components/common/ThemedTag';
import { RobotOutlined } from '@ant-design/icons';
import type { FanpageKpiLastScan, PageLifecycleInfo } from '@/lib/api/fanpage-kpi.api';
import { LifecycleTag } from './kpi-status';
import type { FanpageKpiFill } from '@/lib/hooks/useFanpages';

const { Text } = Typography;

const fmt = (n: number) => n.toLocaleString('vi-VN');
/** "14:05 30/11" theo giờ VN (UTC+7, không có giờ mùa hè). */
export const vnScanTime = (iso: string): string => {
    const d = new Date(new Date(iso).getTime() + 7 * 3600 * 1000);
    const p = (n: number) => String(n).padStart(2, '0');
    return `${p(d.getUTCHours())}:${p(d.getUTCMinutes())} ${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}`;
};

/** Link sang Báo cáo KPI Fanpage, mở đúng ngày của lần quét + đánh dấu Page (`?date=&page=`). */
export const kpiReportHref = (scan: Pick<FanpageKpiLastScan, 'reportDate' | 'fanpageId'>): string =>
    `/bao-cao-kpi-fanpage?date=${scan.reportDate}&page=${scan.fanpageId}`;

/** Ngày lịch VN (YYYY-MM-DD) của 1 thời điểm. */
const vnDay = (iso: string | number): string => new Date(new Date(iso).getTime() + 7 * 3600 * 1000).toISOString().slice(0, 10);

/** Huy hiệu kéo bù số liệu KPI (Đang kéo bù / Kẹt / Chưa có reel). */
export function FanpageKpiFillTag({ fill }: { fill: FanpageKpiFill | undefined }) {
    if (!fill) return null;
    if (fill.kind === 'no_reels')
        return (
            <Tooltip title={`Page mới chưa đăng reel / video nào (từ ${vnScanTime(fill.since)}) - bot bỏ qua kéo bù, lượt quét tối kiểm tra lại.`}>
                <Tag style={{ marginInlineEnd: 0 }}>Chưa có reel</Tag>
            </Tooltip>
        );
    const days = fill.missingDays ? ` (${fill.missingDays} ngày)` : '';
    return fill.kind === 'stuck' ? (
        <Tooltip title={fill.reason}>
            <Tag color="error" style={{ marginInlineEnd: 0 }}>Kẹt kéo bù{days}</Tag>
        </Tooltip>
    ) : (
        <Tooltip title="Page còn thiếu ngày đã chốt so với các Page khác - bot tự kéo bù khi rảnh (lần lượt từng Page).">
            <Tag color="processing" style={{ marginInlineEnd: 0 }}>Đang kéo bù{days}</Tag>
        </Tooltip>
    );
}

/**
 * Ô \"Bot quét\": lần quét gần nhất của Page + link sang Báo cáo KPI. `scan` undefined = chưa quét lần nào.
 * Chưa được quét hôm nay (giờ VN) thì làm mờ + ghi "chưa quét hôm nay". `fill`: huy hiệu kéo bù.
 */
export function FanpageBotScan({
    scan,
    compact = false,
    fill,
    now,
    lifecycle,
}: {
    scan: FanpageKpiLastScan | undefined;
    compact?: boolean;
    fill?: FanpageKpiFill;
    now?: number;
    /** Trạng thái vòng đời Page (1 nhãn ngắn, ẩn khi Hoạt động). */
    lifecycle?: PageLifecycleInfo | null;
}) {
    // "Hôm nay" chốt lúc component hiện lên (không gọi Date.now() mỗi lần render).
    const [mountedAt] = useState(() => Date.now());
    if (!scan)
        return (
            <Space orientation="vertical" size={2}>
                <Text type="secondary" style={{ fontSize: 12 }}>Bot chưa quét</Text>
                <LifecycleTag lc={lifecycle} />
                {lifecycle?.status !== 'no_reels' && <FanpageKpiFillTag fill={fill} />}
            </Space>
        );
    const stale = vnDay(scan.scannedAt) < vnDay(now ?? mountedAt);
    return (
        <Space orientation="vertical" size={0} style={stale ? { opacity: 0.6 } : undefined}>
            <Space size={4} wrap>
                <Tooltip title={stale ? 'Lần bot quét gần nhất (giờ VN) - hôm nay bot CHƯA quét Page này' : 'Lần bot quét Facebook gần nhất (giờ VN)'}>
                    <Text style={{ fontSize: 13 }}><RobotOutlined /> {vnScanTime(scan.scannedAt)}</Text>
                </Tooltip>
                {!scan.isFinal && <Tag color="warning" style={{ marginInlineEnd: 0 }}>tạm</Tag>}
                {stale && <Text type="secondary" style={{ fontSize: 12 }}>chưa quét hôm nay</Text>}
            </Space>
            <Space size={4} wrap>
                <LifecycleTag lc={lifecycle} />
                {lifecycle?.status !== 'no_reels' && lifecycle?.status !== 'suspect_hidden' && <FanpageKpiFillTag fill={fill} />}
            </Space>
            {!compact && (
                <Text type="secondary" style={{ fontSize: 12 }}>
                    {fmt(scan.clipCount)} clip · ≈{fmt(scan.totalViews)} view
                </Text>
            )}
            <Link href={kpiReportHref(scan)} style={{ fontSize: 12 }}>Xem Báo cáo KPI</Link>
        </Space>
    );
}
