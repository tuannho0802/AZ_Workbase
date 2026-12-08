'use client';

import { useState } from 'react';
import { Button, Card, Col, Empty, Result, Row, Segmented, Skeleton, Space, Statistic, Tooltip, Typography } from 'antd';
import { Tag } from '@/components/common/ThemedTag';
import { LinkOutlined, RobotOutlined } from '@ant-design/icons';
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

/** "07/12/26" từ 'YYYY-MM-DD'. */
export const shortDate = (d: string) => `${d.slice(8, 10)}/${d.slice(5, 7)}/${d.slice(2, 4)}`;
/** "09:05 08/12" giờ VN. */
const vnClock = (iso: string) => {
    const d = new Date(new Date(iso).getTime() + 7 * 3600 * 1000);
    const p = (n: number) => String(n).padStart(2, '0');
    return `${p(d.getUTCHours())}:${p(d.getUTCMinutes())} ${p(d.getUTCDate())}/${p(d.getUTCMonth() + 1)}`;
};

/** 1 dòng Page gọn: tên + link, nhãn nhịp đăng, bài gần nhất / tuần này, người phụ trách. */
function TodayCard({ item, onOpen }: { item: FanpageTodayItem; onOpen: (id: number) => void }) {
    const c = item.cadence;
    const need = postsNeeded(c);
    return (
        <Card size="small" style={{ marginBottom: 6 }} styles={{ body: { padding: '8px 12px' } }}>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', gap: 8, justifyContent: 'space-between' }}>
                <Space wrap size={6}>
                    <PlatformTag platform={item.platform} />
                    <Button type="link" style={{ padding: 0, height: 'auto', fontWeight: 600 }} onClick={() => onOpen(item.id)}>
                        {item.name}
                    </Button>
                    <a href={item.url} target="_blank" rel="noopener noreferrer" aria-label="Mở Page">
                        <LinkOutlined />
                    </a>
                    <CadenceBadge cadence={c} />
                    <HealthTag health={item.health} />
                    {c.postedToday && (
                        <Tooltip title="Bot đã thấy bài hôm nay (lượt quét tối - số liệu tạm tính).">
                            <Tag color="success" style={{ marginInlineEnd: 0 }}>Hôm nay có bài</Tag>
                        </Tooltip>
                    )}
                </Space>
                <Space wrap size={4}>
                    {item.owners.map((o) => (
                        <OwnerTag key={o.id} user={o} primary={o.id === item.ownerId && item.owners.length > 1} />
                    ))}
                </Space>
            </div>
            <Text type="secondary" style={{ fontSize: 12 }}>
                Bài gần nhất: {formatSinceLastPost(c)} · Tuần này: {formatWeekProgress(c)}
                {need > 0 ? ` (thiếu ${need})` : ''}
            </Text>
        </Card>
    );
}

type Group = 'needAction' | 'postedYesterday' | 'ok';

/**
 * Tab "Hôm nay": 3 ô tóm tắt (bấm để xem nhóm) + danh sách Page của nhóm đang chọn.
 * "Đã đăng HÔM QUA" vì bot chốt số liệu ngày hôm qua vào sáng nay (số hôm nay còn đang tạm tính).
 */
export function FanpageTodayTab({ enabled, onOpenDetail }: Props) {
    const { today, isLoading } = useFanpageToday(enabled);
    const [picked, setPicked] = useState<Group | null>(null);

    if (isLoading || !today) return <Skeleton active paragraph={{ rows: 6 }} />;
    const total = today.counts.needAction + today.counts.postedYesterday + today.counts.ok;
    if (total === 0) return <Empty description="Chưa có Page nào đang theo dõi" />;
    const yesterdayText = today.yesterday ? shortDate(today.yesterday) : '';
    // Mặc định mở nhóm "Cần đăng" nếu có, không thì "Đã đăng hôm qua".
    const group: Group = picked ?? (today.counts.needAction ? 'needAction' : 'postedYesterday');
    const GROUPS: Array<{ key: Group; title: string; value: number; color: string; hint: string }> = [
        { key: 'needAction', title: 'Cần đăng bài', value: today.counts.needAction, color: '#cf1322', hint: `Còn ${today.daysLeftInWeek} ngày trong tuần (tính cả hôm nay)` },
        { key: 'postedYesterday', title: `Đã đăng hôm qua (${yesterdayText})`, value: today.counts.postedYesterday, color: '#389e0d', hint: 'Bot đã chốt số liệu ngày hôm qua' },
        { key: 'ok', title: 'Đang ổn', value: today.counts.ok, color: '#1677ff', hint: 'Chưa tới lúc cần nhắc' },
    ];
    const list = today[group] ?? [];

    return (
        <div>
            <Row gutter={[8, 8]} style={{ marginBottom: 12 }}>
                {GROUPS.map((g) => (
                    <Col key={g.key} xs={24} sm={8}>
                        <Card
                            size="small"
                            hoverable
                            onClick={() => setPicked(g.key)}
                            style={{ borderColor: group === g.key ? g.color : undefined, cursor: 'pointer' }}
                        >
                            <Statistic title={g.title} value={g.value} styles={{ content: { color: g.color } }} />
                            <Text type="secondary" style={{ fontSize: 12 }}>{g.hint}</Text>
                        </Card>
                    </Col>
                ))}
            </Row>
            <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'space-between', gap: 8, marginBottom: 8 }}>
                <Segmented<Group>
                    size="small"
                    value={group}
                    onChange={setPicked}
                    options={GROUPS.map((g) => ({ value: g.key, label: `${g.key === 'postedYesterday' ? `Đã đăng hôm qua (${yesterdayText})` : g.title} · ${g.value}` }))}
                />
                {today.lastBotScanAt && (
                    <Tooltip title="Bài đăng của Page đến từ bot quét Facebook. Bot chốt ngày hôm qua vào lượt sáng, tạm tính hôm nay vào lượt tối.">
                        <Text type="secondary" style={{ fontSize: 12 }}>
                            <RobotOutlined /> Bot quét gần nhất: {vnClock(today.lastBotScanAt)}
                        </Text>
                    </Tooltip>
                )}
            </div>
            {list.length ? (
                list.map((it) => <TodayCard key={it.id} item={it} onOpen={onOpenDetail} />)
            ) : group === 'needAction' ? (
                <Result status="success" title="Hôm nay không còn Page nào cần đăng gấp" style={{ padding: '16px 0' }} />
            ) : (
                <Empty
                    image={Empty.PRESENTED_IMAGE_SIMPLE}
                    description={group === 'postedYesterday' ? `Chưa có Page nào đăng ngày ${yesterdayText}` : 'Không có'}
                />
            )}
        </div>
    );
}
