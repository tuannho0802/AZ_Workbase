'use client';

import Link from 'next/link';
import { Space, Tooltip, Typography } from 'antd';
import { Tag } from '@/components/common/ThemedTag';
import { RobotOutlined } from '@ant-design/icons';
import type { FanpageKpiLastScan } from '@/lib/api/fanpage-kpi.api';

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

/** Ô \"Bot quét\": lần quét gần nhất của Page + link sang Báo cáo KPI. `scan` undefined = chưa quét lần nào. */
export function FanpageBotScan({ scan, compact = false }: { scan: FanpageKpiLastScan | undefined; compact?: boolean }) {
    if (!scan) return <Text type="secondary" style={{ fontSize: 12 }}>Bot chưa quét</Text>;
    return (
        <Space orientation="vertical" size={0}>
            <Space size={4} wrap>
                <Tooltip title="Lần bot quét Facebook gần nhất (giờ VN)">
                    <Text style={{ fontSize: 13 }}><RobotOutlined /> {vnScanTime(scan.scannedAt)}</Text>
                </Tooltip>
                {!scan.isFinal && <Tag color="warning" style={{ marginInlineEnd: 0 }}>tạm</Tag>}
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
