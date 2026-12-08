'use client';

import { Space, Tooltip, Typography } from 'antd';
import dayjs from 'dayjs';
import type { Fanpage } from '@/lib/api/fanpages.api';
import type { FanpageFollowerWatch } from '@/lib/api/fanpage-kpi.api';
import { fmtNum, formatDelta } from '@/lib/utils/fanpageMetrics';
import { FollowerFlagTag } from './FollowerFlagTag';

const { Text } = Typography;

/**
 * Ô Follower ở bảng Page - CHỈ XEM: số mới nhất + chênh lệch + ngày. Không ai (kể cả Admin) nhập / sửa tay; số do bot
 * quét Facebook ghi (Báo cáo KPI Fanpage) để số liệu minh bạch.
 */
export function FanpageFollowerCell({ fanpage, watch }: { fanpage: Fanpage; watch?: FanpageFollowerWatch }) {
    const latest = fanpage.latestMetrics ?? null;
    const delta = latest ? formatDelta(latest.delta, latest.deltaDays) : '';
    return (
        <Space orientation="vertical" size={2}>
            <Tooltip title="Số do bot quét Facebook tự động cập nhật, không nhập tay.">
                <Space orientation="vertical" size={0}>
                    <Text strong>{latest ? fmtNum(latest.followers) : '—'}</Text>
                    {latest && (
                        <Text type="secondary" style={{ fontSize: 12 }}>
                            {delta ? `${delta} · ` : ''}
                            {dayjs(latest.date).format('DD/MM')}
                        </Text>
                    )}
                </Space>
            </Tooltip>
            <FollowerFlagTag watch={watch} />
        </Space>
    );
}
