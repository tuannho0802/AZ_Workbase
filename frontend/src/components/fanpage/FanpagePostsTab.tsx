'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Alert, App, Button, Empty, Input, Popover, Space, Table, Tooltip, Typography } from 'antd';
import { Tag } from '@/components/common/ThemedTag';
import { EditOutlined, LinkOutlined, LockOutlined, RobotOutlined } from '@ant-design/icons';
import type { ColumnsType } from 'antd/es/table';
import dayjs from 'dayjs';
import type { FanpagePost } from '@/lib/api/fanpages.api';
import { fmtNum } from '@/lib/utils/fanpageMetrics';
import { useFanpagePosts, useUpdateFanpagePostNote } from '@/lib/hooks/useFanpages';
import { toastApiError } from '@/lib/utils/error-message.util';
import { PostTitle } from './PostTitle';
import { scrollXOf } from '@/lib/utils/table-scroll';

const { Text } = Typography;
const NOTE_MAX = 5000;
/** Bề rộng phần xem trước ghi chú trong ô (dài hơn thì "…", rê chuột xem đủ). */
const NOTE_PREVIEW_WIDTH = 110;

interface Props {
    fanpageId: number;
    /** Được sửa ghi chú của bài không (= `flags.canManageNotes`, BE kiểm lại `fanpage_notes.manage`). */
    canEditNote?: boolean;
    /** Lọc theo 1 ngày đăng (từ bấm ô heatmap). */
    dateFilter?: string | null;
    onClearDateFilter?: () => void;
    /** Có quyền `fanpage_kpi.view` -> bài viết bot quét có link mở Báo cáo KPI Fanpage đúng ngày + Page. */
    canViewKpi?: boolean;
}

/** Số liệu bài do bot quét reel (Báo cáo KPI Fanpage) - CHỈ XEM. */
const METRIC_COLS: Array<{ key: 'views' | 'likes' | 'comments' | 'shares'; title: string }> = [
    { key: 'views', title: 'Lượt xem' },
    { key: 'likes', title: 'Cảm xúc' },
    { key: 'comments', title: 'Bình luận' },
    { key: 'shares', title: 'Chia sẻ' },
];

/**
 * Ô Ghi chú của 1 bài: xem đủ nội dung (rê chuột / mở ô sửa), sửa nhanh tại chỗ bằng ô nhập nhiều dòng.
 * Ctrl+Enter = lưu, Esc = huỷ, để trống = xoá ghi chú. Chỉ ghi chú - số liệu bài vẫn khoá.
 */
function PostNoteCell({ post, editable, saving, onSave }: { post: FanpagePost; editable: boolean; saving: boolean; onSave: (note: string | null) => Promise<boolean> }) {
    const [open, setOpen] = useState(false);
    const [draft, setDraft] = useState('');
    const note = post.note ?? '';
    const preview = note ? (
        <Tooltip title={<span style={{ whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}>{note}</span>}>
            <Text ellipsis style={{ maxWidth: NOTE_PREVIEW_WIDTH }}>{note}</Text>
        </Tooltip>
    ) : (
        <Text type="secondary">—</Text>
    );
    if (!editable) return preview;
    const commit = async () => {
        const next = draft.trim();
        if (next === note.trim()) return setOpen(false);
        if (await onSave(next || null)) setOpen(false);
    };
    return (
        <Space size={4} align="center" wrap={false}>
            {preview}
            <Popover
                open={open}
                trigger="click"
                placement="bottomRight"
                onOpenChange={(o) => {
                    if (o) setDraft(note);
                    setOpen(o);
                }}
                title="Ghi chú bài đăng"
                content={
                    <Space orientation="vertical" size={8} style={{ width: 300 }}>
                        <Input.TextArea
                            autoFocus
                            value={draft}
                            maxLength={NOTE_MAX}
                            autoSize={{ minRows: 3, maxRows: 8 }}
                            style={{ wordBreak: 'break-word' }}
                            placeholder="Ghi chú cho bài này (để trống = xoá)"
                            onChange={(e) => setDraft(e.target.value)}
                            onKeyDown={(e) => {
                                if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) void commit();
                                if (e.key === 'Escape') setOpen(false);
                            }}
                        />
                        {/* Bộ đếm ký tự nằm chung hàng với nút (không dùng showCount của antd: nó đè lên nút Huỷ / Lưu). */}
                        <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', gap: 8 }}>
                            <Text type="secondary" style={{ fontSize: 12 }}>
                                {draft.length}/{NOTE_MAX} · Ctrl+Enter để lưu
                            </Text>
                            <Space size={6}>
                                <Button size="small" onClick={() => setOpen(false)} disabled={saving}>
                                    Huỷ
                                </Button>
                                <Button size="small" type="primary" loading={saving} onClick={() => void commit()}>
                                    Lưu
                                </Button>
                            </Space>
                        </div>
                    </Space>
                }
            >
                <Button type="text" size="small" icon={<EditOutlined />} aria-label={note ? 'Sửa ghi chú' : 'Thêm ghi chú'} />
            </Popover>
        </Space>
    );
}

/**
 * Tab "Bài đăng" - CHỈ XEM với MỌI người (kể cả Admin): không thêm / dán link / sửa / xoá bài, không nhập số liệu.
 * Ngoại lệ: ghi chú của từng bài sửa nhanh được (quyền ghi chú của Page).
 * Bài và số liệu (lượt xem, cảm xúc, bình luận, chia sẻ) do bot quét Facebook tạo / cập nhật để thông tin minh bạch.
 */
export function FanpagePostsTab({ fanpageId, canEditNote = false, dateFilter, onClearDateFilter, canViewKpi = false }: Props) {
    const { message } = App.useApp();
    const { posts: allPosts, isLoading } = useFanpagePosts(fanpageId);
    const noteMut = useUpdateFanpagePostNote(fanpageId);
    const saveNote = async (post: FanpagePost, note: string | null): Promise<boolean> => {
        try {
            await noteMut.mutateAsync({ postId: post.id, note });
            message.success(note ? 'Đã lưu ghi chú' : 'Đã xoá ghi chú');
            return true;
        } catch (err) {
            toastApiError(message, err, 'Không thể lưu ghi chú');
            return false;
        }
    };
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
            // Có width + scroll.x = tổng: tiêu đề bài dài (200 ký tự) trước đây nằm 1 dòng, kéo bảng rộng gấp đôi khung.
            width: 300,
            render: (_: unknown, p) => (
                <Space orientation="vertical" size={0}>
                    {(p.title || p.source === 'bot') && (
                        <span>
                            {p.title && <PostTitle text={p.title} strong />}
                            {p.kind === 'post' && (
                                <Tooltip title="Bài viết (ảnh / chữ / link) do bot quét Facebook. Không có lượt xem; cảm xúc / bình luận / chia sẻ cùng số với Báo cáo KPI Fanpage.">
                                    <Tag color="blue" style={{ marginInlineStart: p.title ? 6 : 0 }}>Bài viết</Tag>
                                </Tooltip>
                            )}
                            {p.source === 'bot' && p.kind !== 'post' && (
                                <Tooltip title="Bài do bot quét Facebook tạo (Báo cáo KPI Fanpage). Bot cập nhật lượt xem, cảm xúc, bình luận, chia sẻ.">
                                    <Tag color="purple" icon={<RobotOutlined />} style={{ marginInlineStart: p.title ? 6 : 0 }}>Bot</Tag>
                                </Tooltip>
                            )}
                        </span>
                    )}
                    {p.url ? (
                        <a href={p.url} target="_blank" rel="noopener noreferrer">
                            <LinkOutlined /> Mở bài đăng
                        </a>
                    ) : (
                        <Text type="secondary">Bot chưa đọc được link bài</Text>
                    )}
                    {p.kind === 'post' && p.kpiDate && canViewKpi && (
                        <Link href={`/bao-cao-kpi-fanpage?date=${p.kpiDate}&page=${p.fanpageId}`} style={{ fontSize: 12 }}>
                            Xem trong Báo cáo KPI ({dayjs(p.kpiDate).format('DD/MM')})
                        </Link>
                    )}
                </Space>
            ),
        },
        // Mọi số liệu bài CHỈ XEM (bot quét reel cập nhật) - kể cả Admin cũng không sửa.
        ...METRIC_COLS.map((c) => ({
            title: c.title,
            dataIndex: c.key,
            width: 84,
            align: 'right' as const,
            render: (v: number | null | undefined, p: FanpagePost) =>
                v == null ? (
                    <Tooltip
                        title={
                            p.kind === 'post'
                                ? c.key === 'views'
                                    ? 'Bài viết không có lượt xem trên Facebook.'
                                    : 'Bot chưa đọc được số này của bài viết.'
                                : 'Bot chưa quét được số này (bài không có link reel, hoặc chưa chạy Quét bù số liệu ở Báo cáo KPI Fanpage).'
                        }
                    >
                        <span style={{ opacity: 0.55 }}>—</span>
                    </Tooltip>
                ) : (
                    fmtNum(v)
                ),
        })),
        {
            title: 'Ghi chú',
            dataIndex: 'note',
            width: 160,
            render: (_: string | null, p: FanpagePost) => (
                <PostNoteCell
                    post={p}
                    editable={canEditNote && p.kind !== 'post'} // bài viết bot quét (id âm) chỉ xem
                    saving={noteMut.isPending && noteMut.variables?.postId === p.id}
                    onSave={(note) => saveNote(p, note)}
                />
            ),
        },
        {
            title: 'Nguồn',
            key: 'by',
            width: 150,
            render: (_: unknown, p) =>
                p.source === 'bot' ? (
                    <Tooltip title={`${p.kind === 'post' ? 'Bài đăng lúc' : 'Bot tạo lúc'} ${dayjs(p.createdAt).format('HH:mm DD/MM/YYYY')}`}>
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
                description={`Bot quét Facebook tự tạo bài (reel và bài viết) và cập nhật lượt xem, cảm xúc, bình luận, chia sẻ. Không ai (kể cả Admin) thêm, sửa hay xoá để số liệu minh bạch.${canEditNote ? ' Riêng cột Ghi chú: bấm biểu tượng bút để ghi chú nhanh cho từng bài.' : ''}`}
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
                locale={{
                    emptyText: (
                        <Empty
                            description={
                                <>
                                    {dateFilter ? 'Không có bài nào ngày này' : 'Chưa có bài đăng nào'}
                                </>
                            }
                        />
                    ),
                }}
                scroll={{ x: scrollXOf(columns) }}
            />
        </Space>
    );
}
