'use client';

import { useState } from 'react';
import { Button, Empty, Segmented, Spin, Timeline, Typography } from 'antd';
import { Tag } from '@/components/common/ThemedTag';
import { RobotOutlined, UserOutlined } from '@ant-design/icons';
import dayjs from 'dayjs';
import type { FanpageActivityItem } from '@/lib/api/fanpages.api';
import { useFanpageActivity, useFanpageKpiFill, useFanpageKpiLastScans } from '@/lib/hooks/useFanpages';
import { useMyPermissions } from '@/lib/hooks/useMyPermissions';
import { FanpageBotScan } from './FanpageBotScan';
import { themeBg } from '@/lib/user-settings/themed-colors';

const { Text } = Typography;

type SourceFilter = 'all' | 'manual' | 'bot';

/** Người thực hiện 1 dòng nhật ký: bot (không có người) hoặc tên nhân viên. Hàm thuần, export để test. */
export const activityActorLabel = (a: Pick<FanpageActivityItem, 'source' | 'actor'>): string =>
    a.source === 'bot' ? 'Bot quét Facebook' : (a.actor?.name ?? 'Hệ thống');

/**
 * Tab \"Nhật ký cập nhật\" của Page: thao tác tay (sửa Page, bài đăng, số liệu) + bot đồng bộ từ Báo cáo KPI Fanpage.
 * Câu tóm tắt do BE dựng sẵn (tiếng Việt) -> hiện thẳng. Người có `fanpage_kpi.view` thấy thêm lần bot quét gần nhất + link sang báo cáo.
 */
export function FanpageActivityTab({ fanpageId }: { fanpageId: number }) {
    const [source, setSource] = useState<SourceFilter>('all');
    const { items, isLoading, hasMore, loadMore, loadingMore } = useFanpageActivity(fanpageId, source);
    const { can } = useMyPermissions();
    const canKpi = can('fanpage_kpi.view');
    const { byPage, lifecycles } = useFanpageKpiLastScans(canKpi);
    const { byPage: fill } = useFanpageKpiFill(canKpi);

    return (
        <div>
            {canKpi && (
                <div style={{ marginBottom: 12, padding: '8px 12px', background: themeBg('#fafafa'), borderRadius: 8 }}>
                    <Text type="secondary" style={{ fontSize: 12, display: 'block', marginBottom: 2 }}>Bot quét gần nhất</Text>
                    <FanpageBotScan scan={byPage.get(fanpageId)} fill={fill.get(fanpageId)} lifecycle={lifecycles.get(fanpageId)} />
                </div>
            )}
            <Segmented
                size="small"
                style={{ marginBottom: 12 }}
                value={source}
                onChange={(v) => setSource(v as SourceFilter)}
                options={[
                    { label: 'Tất cả', value: 'all' },
                    { label: 'Thủ công', value: 'manual' },
                    { label: 'Bot', value: 'bot' },
                ]}
            />
            {isLoading ? (
                <Spin />
            ) : items.length === 0 ? (
                <Empty description="Chưa có cập nhật nào được ghi lại" />
            ) : (
                <>
                    <Timeline
                        items={items.map((e) => ({
                            key: e.id,
                            color: e.source === 'bot' ? 'purple' : 'blue',
                            content: (
                                <div>
                                    <div style={{ overflowWrap: 'anywhere' }}>{e.summary}</div>
                                    <Text type="secondary" style={{ fontSize: 12 }}>
                                        {dayjs(e.createdAt).format('HH:mm DD/MM/YYYY')} ·{' '}
                                        <Tag color={e.source === 'bot' ? 'purple' : 'blue'} icon={e.source === 'bot' ? <RobotOutlined /> : <UserOutlined />} style={{ marginInlineEnd: 0 }}>
                                            {activityActorLabel(e)}
                                        </Tag>
                                    </Text>
                                </div>
                            ),
                        }))}
                    />
                    {hasMore && (
                        <Button block loading={loadingMore} onClick={loadMore}>
                            Xem thêm
                        </Button>
                    )}
                </>
            )}
        </div>
    );
}
