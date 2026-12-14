'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { App, Button, Card, Space, Tabs, Tooltip, Typography } from 'antd';
import { SyncOutlined } from '@ant-design/icons';
import { PageHeader } from '@/components/common/PageHeader';
import { NewsList } from '@/components/market-news/NewsList';
import { EconomicCalendar } from '@/components/market-news/EconomicCalendar';
import { MarketChart } from '@/components/market-news/MarketChart';
import { useMyPermissions } from '@/lib/hooks/useMyPermissions';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useMarketSync, useMarketSyncStatus } from '@/lib/hooks/useMarketNews';
import { describeSyncResult } from '@/lib/market-news/market-news.util';
import { formatFullTime, formatRelative } from '@/lib/utils/relative-time';

const TABS = ['news', 'calendar', 'chart'] as const;
type TabKey = (typeof TABS)[number];

/**
 * Tin tức thị trường: tin vn.investing.com, lịch kinh tế Forex Factory, biểu đồ TradingView.
 * Quyền `market_news.view` (mặc định mở cho mọi người trừ phòng Media), nút đồng bộ tay cần `market_news.sync`.
 */
function MarketNewsPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { message } = App.useApp();
  const user = useAuthStore((s) => s.user);
  const { can, isLoading: permLoading } = useMyPermissions();
  const canView = can('market_news.view');
  const canSync = can('market_news.sync');
  const initialTab = searchParams.get('tab');
  const [tab, setTab] = useState<TabKey>(TABS.includes(initialTab as TabKey) ? (initialTab as TabKey) : 'news');
  const status = useMarketSyncStatus(canView);
  const sync = useMarketSync();

  useEffect(() => {
    if (!permLoading && user && !canView) router.replace('/');
  }, [permLoading, user, canView, router]);

  if (!canView) return null;

  const lastOk = status.data?.news.lastSuccess;
  const lastNews = status.data?.news.last;
  const lastFailed = lastNews && lastNews.status === 'failed';

  const onSync = () =>
    sync.mutate(undefined, {
      onSuccess: (r) => {
        const d = describeSyncResult(r);
        message[d.type](d.text);
      },
    });

  const changeTab = (k: string) => {
    setTab(k as TabKey);
    const p = new URLSearchParams(searchParams.toString());
    p.set('tab', k);
    router.replace(`/tin-tuc?${p.toString()}`, { scroll: false });
  };

  return (
    <div>
      <PageHeader
        title="Tin tức thị trường"
        description="Tin tức tiếng Việt từ Investing.com, lịch kinh tế Forex Factory và biểu đồ giá. Tự cập nhật mỗi 12 tiếng và khi mở trang mà tin đã cũ hơn 3 tiếng."
        extra={
          <Space wrap>
            <Typography.Text type={lastFailed ? 'warning' : 'secondary'} style={{ fontSize: 12 }}>
              {lastOk ? (
                <Tooltip title={formatFullTime(lastOk.startedAt)}>Cập nhật {formatRelative(lastOk.startedAt)}</Tooltip>
              ) : (
                'Chưa đồng bộ lần nào'
              )}
              {lastFailed ? ' · lần gần nhất bị lỗi' : ''}
            </Typography.Text>
            {canSync && (
              <Button icon={<SyncOutlined spin={sync.isPending} />} loading={sync.isPending} onClick={onSync}>
                Đồng bộ ngay
              </Button>
            )}
          </Space>
        }
      />
      <Card styles={{ body: { paddingTop: 4 } }}>
        <Tabs
          activeKey={tab}
          onChange={changeTab}
          destroyOnHidden={false}
          items={[
            { key: 'news', label: 'Tin tức', children: <NewsList /> },
            { key: 'calendar', label: 'Lịch kinh tế', children: tab === 'calendar' ? <EconomicCalendar /> : null },
            { key: 'chart', label: 'Biểu đồ', children: tab === 'chart' ? <MarketChart /> : null },
          ]}
        />
      </Card>
    </div>
  );
}

// useSearchParams() bắt buộc bọc Suspense ở App Router (cùng cách fanpage/page.tsx).
export default function MarketNewsPage() {
  return (
    <Suspense fallback={null}>
      <MarketNewsPageContent />
    </Suspense>
  );
}
