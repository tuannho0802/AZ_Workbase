'use client';

import { Button, Card, Collapse, Empty, Result, Skeleton, Space, Typography } from 'antd';
import { Tag } from '@/components/common/ThemedTag';
import { LinkOutlined } from '@ant-design/icons';
import type { FanpageTodayItem } from '@/lib/api/fanpages.api';
import { useFanpageToday } from '@/lib/hooks/useFanpages';
import { formatSinceLastPost, formatWeekProgress, postsNeeded } from '@/lib/utils/fanpageCadence';
import { CadenceBadge } from './CadenceBadge';
import { HealthTag } from './HealthTag';
import { OwnerTag } from './OwnerTag';
import { PlatformTag } from './PlatformTag';

const { Text } = Typography;

interface Props {
    enabled: boolean;
    onOpenDetail: (id: number) => void;
}

function TodayCard({ item, onOpen }: { item: FanpageTodayItem; onOpen: (id: number) => void }) {
    const c = item.cadence;
    const need = postsNeeded(c);
    return (
        <Card size="small" style={{ marginBottom: 8 }}>
            <Space style={{ width: '100%', justifyContent: 'space-between' }} align="start" wrap>
                <Space orientation="vertical" size={2}>
                    <Space wrap>
                        <PlatformTag platform={item.platform} />
                        <Button type="link" style={{ padding: 0, height: 'auto', fontWeight: 600 }} onClick={() => onOpen(item.id)}>
                            {item.name}
                        </Button>
                        <a href={item.url} target="_blank" rel="noopener noreferrer" aria-label="Mở Page">
                            <LinkOutlined />
                        </a>
                    </Space>
                    <Space wrap size={4}>
                        <CadenceBadge cadence={c} />
                        <HealthTag health={item.health} />
                        <Text type="secondary" style={{ fontSize: 12 }}>
                            Bài gần nhất: {formatSinceLastPost(c)} · Tuần này: {formatWeekProgress(c)}
                            {need > 0 ? ` (thiếu ${need})` : ''}
                        </Text>
                    </Space>
                    <Space wrap size={2}>
                        {item.owners.map((o) => (
                            <OwnerTag key={o.id} user={o} primary={o.id === item.ownerId && item.owners.length > 1} />
                        ))}
                    </Space>
                </Space>
            </Space>
        </Card>
    );
}

/** Tab "Hôm nay" (B3): Page cần đăng / đã đăng hôm nay / đang ổn. Phân nhóm do BE (cùng nguồn nhịp đăng với bảng - X2). */
export function FanpageTodayTab({ enabled, onOpenDetail }: Props) {
    const { today, isLoading } = useFanpageToday(enabled);

    if (isLoading || !today) return <Skeleton active paragraph={{ rows: 6 }} />;
    const total = today.counts.needAction + today.counts.postedToday + today.counts.ok;
    if (total === 0) return <Empty description="Chưa có Page nào đang theo dõi" />;

    return (
        <div>
            {today.needAction.length === 0 ? (
                <Result status="success" title="Hôm nay không còn Page nào cần đăng gấp" style={{ padding: '16px 0' }} />
            ) : (
                <div style={{ marginBottom: 16 }}>
                    <Space style={{ marginBottom: 8 }}>
                        <Text strong>Cần đăng bài</Text>
                        <Tag color="red">{today.counts.needAction}</Tag>
                        <Text type="secondary">Còn {today.daysLeftInWeek} ngày trong tuần (tính cả hôm nay)</Text>
                    </Space>
                    {today.needAction.map((it) => (
                        <TodayCard key={it.id} item={it} onOpen={onOpenDetail} />
                    ))}
                </div>
            )}
            <Collapse
                ghost
                items={[
                    {
                        key: 'posted',
                        label: `Đã đăng hôm nay (${today.counts.postedToday})`,
                        children: today.postedToday.length ? (
                            today.postedToday.map((it) => <TodayCard key={it.id} item={it} onOpen={onOpenDetail} />)
                        ) : (
                            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Chưa có Page nào đăng hôm nay" />
                        ),
                    },
                    {
                        key: 'ok',
                        label: `Đang ổn, chưa đăng hôm nay (${today.counts.ok})`,
                        children: today.ok.length ? (
                            today.ok.map((it) => <TodayCard key={it.id} item={it} onOpen={onOpenDetail} />)
                        ) : (
                            <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Không có" />
                        ),
                    },
                ]}
            />
        </div>
    );
}
