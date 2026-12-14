'use client';

import { useState } from 'react';
import { Alert, Empty, Input, Pagination, Segmented, Skeleton, Space, Typography } from 'antd';
import { Tag } from '@/components/common/ThemedTag';
import { useMarketNews } from '@/lib/hooks/useMarketNews';
import { formatFullTime, formatRelative } from '@/lib/utils/relative-time';
import { useIsMobile } from '@/lib/hooks/useIsMobile';
import type { MarketNewsItem } from '@/lib/api/market-news.api';

const PAGE_SIZE = 20;

function Thumb({ src }: { src: string | null }) {
  const [broken, setBroken] = useState(false);
  if (!src || broken) return null;
  return (
    // Ảnh của Investing.com (URL gốc, không tải về server) - không gửi Referer.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={src}
      alt=""
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => setBroken(true)}
      style={{ width: 120, height: 72, objectFit: 'cover', borderRadius: 6, flexShrink: 0 }}
    />
  );
}

function NewsRow({ item, labels }: { item: MarketNewsItem; labels: Map<string, string> }) {
  return (
    <div style={{ display: 'flex', gap: 12, padding: '12px 0', borderBottom: '1px solid var(--ant-color-split, rgba(5,5,5,0.06))' }}>
      <Thumb src={item.imageUrl} />
      <div style={{ minWidth: 0, flex: 1 }}>
        <Typography.Link href={item.link} target="_blank" rel="noopener noreferrer" strong style={{ fontSize: 15 }}>
          {item.title}
        </Typography.Link>
        <div style={{ marginTop: 6, display: 'flex', flexWrap: 'wrap', gap: 6, alignItems: 'center' }}>
          <Typography.Text type="secondary" title={formatFullTime(item.publishedAt)} style={{ fontSize: 12 }}>
            {formatRelative(item.publishedAt)} · {item.author ?? 'Investing.com'}
          </Typography.Text>
          {item.categories.map((c) => (
            <Tag key={c} style={{ marginInlineEnd: 0 }}>
              {labels.get(c) ?? c}
            </Tag>
          ))}
        </div>
      </div>
    </div>
  );
}

export function NewsList({ category, onCategoryChange }: { category: string; onCategoryChange: (c: string) => void }) {
  const isMobile = useIsMobile();
  const [search, setSearch] = useState('');
  const [page, setPage] = useState(1);
  const { data, isLoading, isError, isFetching } = useMarketNews({ page, limit: PAGE_SIZE, category: category || undefined, search: search || undefined });
  const labels = new Map((data?.categories ?? []).map((c) => [c.code, c.label]));

  return (
    <Space orientation="vertical" size={12} style={{ width: '100%' }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, justifyContent: 'space-between' }}>
        <div style={{ overflowX: 'auto', maxWidth: '100%' }}>
          <Segmented
            value={category}
            onChange={(v) => {
              onCategoryChange(String(v));
              setPage(1);
            }}
            options={[{ label: 'Tất cả', value: '' }, ...(data?.categories ?? []).map((c) => ({ label: c.label, value: c.code }))]}
          />
        </div>
        <Input.Search
          allowClear
          placeholder="Tìm theo tiêu đề"
          style={{ width: isMobile ? '100%' : 260 }}
          onSearch={(v) => {
            setSearch(v.trim());
            setPage(1);
          }}
        />
      </div>
      {data?.refreshing && <Alert type="info" showIcon title="Đang cập nhật tin mới từ Investing.com - tải lại sau ít phút để xem." />}
      {isError ? (
        <Alert type="error" showIcon title="Không tải được tin tức" />
      ) : isLoading ? (
        <Skeleton active paragraph={{ rows: 8 }} />
      ) : !data?.items.length ? (
        <Empty description={search ? 'Không có tin khớp từ khoá' : 'Chưa có tin - bấm "Đồng bộ ngay" hoặc chờ lượt tự cập nhật'} />
      ) : (
        <div style={{ opacity: isFetching ? 0.6 : 1 }}>
          {data.items.map((it) => (
            <NewsRow key={it.id} item={it} labels={labels} />
          ))}
        </div>
      )}
      {!!data?.total && data.total > PAGE_SIZE && (
        <Pagination align="center" current={page} pageSize={PAGE_SIZE} total={data.total} showSizeChanger={false} onChange={setPage} size={isMobile ? 'small' : undefined} />
      )}
      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        Nguồn: Investing.com (RSS tiếng Việt). Bấm tiêu đề để đọc bài gốc.
      </Typography.Text>
    </Space>
  );
}
