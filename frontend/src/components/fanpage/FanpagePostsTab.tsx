'use client';

import { Alert, Button, Empty, Space, Table, Tag, Tooltip } from 'antd';
import { LinkOutlined, LockOutlined, RobotOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import dayjs from 'dayjs';
import type { FanpagePost } from '@/lib/api/fanpages.api';
import { fmtNum } from '@/lib/utils/fanpageMetrics';
import { useFanpagePosts } from '@/lib/hooks/useFanpages';
import { PostTypeTag } from './PostTypeTag';
import { PostTitle } from './PostTitle';

interface Props {
    fanpageId: number;
    /** Lọc theo 1 ngày đăng (từ bấm ô heatmap). */
    dateFilter?: string | null;
    onClearDateFilter?: () => void;
}

/** Số liệu bài do bot quét reel (Báo cáo KPI Fanpage) - CHỈ XEM. */
const METRIC_COLS: Array<{ key: 'views' | 'likes' | 'comments' | 'shares'; title: string }> = [
    { key: 'views', title: 'Lượt xem' },
    { key: 'likes', title: 'Cảm xúc' },
    { key: 'comments', title: 'Bình luận' },
    { key: 'shares', title: 'Chia sẻ' },
];

/**
 * Tab "Bài đăng" - CHỈ XEM với MỌI người (kể cả Admin): không thêm / dán link / sửa / xoá bài, không nhập số liệu.
 * Bài và số liệu (lượt xem, cảm xúc, bình luận, chia sẻ) do bot quét Facebook tạo / cập nhật để thông tin minh bạch.
 */
export function FanpagePostsTab({ fanpageId, dateFilter, onClearDateFilter }: Props) {
    const { posts: allPosts, isLoading } = useFanpagePosts(fanpageId);
    const posts = dateFilter ? allPosts.filter((p) => p.postedDate === dateFilter) : allPosts;

    const columns: ColumnsType<FanpagePost> = [
        {
            title: 'Ngày đăng',
            dataIndex: 'postedDate',
            width: 110,
            render: (d: string | null) => (d ? dayjs(d).format('DD/MM/YYYY') : '—'),
        },
        {
            title: 'Bài đăng',
            key: 'post',
            render: (_: unknown, p) => (
                <Space orientation="vertical" size={0}>
                    {(p.title || p.source === 'bot') && (
                        <span>
                            {p.title && <PostTitle text={p.title} strong />}
                            {p.source === 'bot' && (
                                <Tooltip title="Bài do bot quét Facebook tạo (Báo cáo KPI Fanpage). Bot cập nhật lượt xem, cảm xúc, bình luận, chia sẻ.">
                                    <Tag color="purple" icon={<RobotOutlined />} style={{ marginInlineStart: p.title ? 6 : 0 }}>Bot</Tag>
                                </Tooltip>
                            )}
                        </span>
                    )}
                    <a href={p.url} target="_blank" rel="noopener noreferrer">
                        <LinkOutlined /> Mở bài đăng
                    </a>
                </Space>
            ),
        },
        {
            title: 'Loại bài',
            key: 'postType',
            width: 110,
            render: (_: unknown, p: FanpagePost) => <PostTypeTag type={p.postType} />,
        },
        // Mọi số liệu bài CHỈ XEM (bot quét reel cập nhật) - kể cả Admin cũng không sửa.
        ...METRIC_COLS.map((c) => ({
            title: c.title,
            dataIndex: c.key,
            width: 84,
            align: 'right' as const,
            render: (v: number | null | undefined) =>
                v == null ? (
                    <Tooltip title="Bot chưa quét được số này (bài không có link reel, hoặc chưa chạy Quét bù số liệu ở Báo cáo KPI Fanpage).">
                        <span style={{ opacity: 0.55 }}>—</span>
                    </Tooltip>
                ) : (
                    fmtNum(v)
                ),
        })),
        {
            title: 'Ghi chú',
            dataIndex: 'note',
            ellipsis: true,
            render: (n: string | null) =>
                n ? (
                    <Tooltip title={<span style={{ whiteSpace: 'pre-wrap' }}>{n}</span>}>
                        <span>{n}</span>
                    </Tooltip>
                ) : (
                    '—'
                ),
        },
        {
            title: 'Nguồn',
            key: 'by',
            width: 150,
            render: (_: unknown, p) =>
                p.source === 'bot' ? (
                    <Tooltip title={`Bot tạo lúc ${dayjs(p.createdAt).format('HH:mm DD/MM/YYYY')}`}>
                        <span>Bot quét Facebook</span>
                    </Tooltip>
                ) : (
                    <Tooltip title={`Bài nhập tay trước khi khoá số liệu, lúc ${dayjs(p.createdAt).format('HH:mm DD/MM/YYYY')}`}>
                        <span>{p.createdBy?.name ?? '—'} (nhập tay cũ)</span>
                    </Tooltip>
                ),
        },
    ];

    return (
        <Space orientation="vertical" style={{ width: '100%' }}>
            <Alert
                type="info"
                showIcon
                icon={<LockOutlined />}
                title="Bài đăng và số liệu chỉ xem"
                description="Bot quét Facebook tự tạo bài và cập nhật lượt xem, cảm xúc, bình luận, chia sẻ. Không ai (kể cả Admin) thêm, sửa hay xoá để số liệu minh bạch."
            />
            {dateFilter && (
                <Alert
                    type="info"
                    showIcon
                    title={`Đang xem bài đăng ngày ${dayjs(dateFilter).format('DD/MM/YYYY')} (${posts.length} bài)`}
                    action={
                        <Button size="small" onClick={onClearDateFilter}>
                            Bỏ lọc
                        </Button>
                    }
                />
            )}
            <Table<FanpagePost>
                rowKey="id"
                size="small"
                loading={isLoading}
                columns={columns}
                dataSource={posts}
                pagination={{ pageSize: 10, hideOnSinglePage: true }}
                locale={{ emptyText: <Empty description={dateFilter ? 'Không có bài nào ngày này' : 'Chưa có bài đăng nào'} /> }}
                scroll={{ x: 'max-content' }}
            />
        </Space>
    );
}
