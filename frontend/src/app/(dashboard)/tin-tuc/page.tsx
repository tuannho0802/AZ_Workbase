'use client';

import { Suspense, useEffect, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { App, Button, Card, Space, Tabs, Tooltip, Typography } from 'antd';
import { SyncOutlined } from '@ant-design/icons';
import { PageHeader } from '@/components/common/PageHeader';
import { NewsList } from '@/components/market-news/NewsList';
import { EconomicCalendar } from '@/components/market-news/EconomicCalendar';
import { MarketBoard } from '@/components/market-news/MarketBoard';
import { MarketTickerBar } from '@/components/market-news/MarketTickerBar';
import { MarketDataStrip } from '@/components/market-news/MarketDataStrip';
import { useMyPermissions } from '@/lib/hooks/useMyPermissions';
import { useIsMobile } from '@/lib/hooks/useIsMobile';
import { useAuthStore } from '@/lib/stores/auth.store';
import { useMarketSync, useMarketSyncStatus } from '@/lib/hooks/useMarketNews';
import { describeSyncResult } from '@/lib/market-news/market-news.util';
import { formatFullTime, formatRelative } from '@/lib/utils/relative-time';
import { MARKET_TABS, readMarketPrefs, writeMarketPrefs, type MarketPrefs, type MarketTab } from '@/lib/market-news/market-prefs';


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
  const isMobile = useIsMobile();
  const canView = can('market_news.view');
  const canSync = can('market_news.sync');
  // Cách xem lần trước (localStorage theo user - xem market-prefs.ts). `?tab=` trên URL thắng tab đã nhớ.
  const [prefs, setPrefs] = useState<MarketPrefs>(() => readMarketPrefs(user?.id));
  const [prefsUser, setPrefsUser] = useState(user?.id);
  if (prefsUser !== user?.id) {
    setPrefsUser(user?.id);
    setPrefs(readMarketPrefs(user?.id));
  }
  const updatePrefs = (patch: Partial<MarketPrefs>) =>
    setPrefs((p) => {
      const next = { ...p, ...patch };
      writeMarketPrefs(user?.id, next);
      return next;
    });
  const setTicker = (on: boolean) => updatePrefs({ widgets: { ...prefs.widgets, ticker: on } });
  const setStrip = (on: boolean) => updatePrefs({ marketStrip: on });
  const urlTab = searchParams.get('tab');
  const tab: MarketTab = MARKET_TABS.includes(urlTab as MarketTab) ? (urlTab as MarketTab) : prefs.tab;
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
    updatePrefs({ tab: k as MarketTab });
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
      <Card styles={{ body: isMobile ? { padding: '4px 10px 12px' } : { paddingTop: 4 } }}>
        <Tabs
          activeKey={tab}
          onChange={changeTab}
          destroyOnHidden={false}
          items={[
            { key: 'news', label: 'Tin tức', children: (
                <>
                  {tab === 'news' && (
                    <>
                      <MarketTickerBar visible={prefs.widgets.ticker} onToggle={setTicker} />
                      <MarketDataStrip visible={prefs.marketStrip} onToggle={setStrip} />
                    </>
                  )}
                  <NewsList category={prefs.newsCategory} onCategoryChange={(newsCategory) => updatePrefs({ newsCategory })} />
                </>
              ),
            },
            {
              key: 'calendar',
              label: 'Lịch kinh tế',
              children:
                tab === 'calendar' ? (
                  <>
                    <MarketTickerBar visible={prefs.widgets.ticker} onToggle={setTicker} />
                    <MarketDataStrip visible={prefs.marketStrip} onToggle={setStrip} />
                    <EconomicCalendar impacts={prefs.calendarImpacts} currencies={prefs.calendarCurrencies} onChange={updatePrefs} />
                  </>
                ) : null,
            },
            // Chỉ dựng widget TradingView khi đang mở tab (mỗi widget là 1 iframe nặng).
            { key: 'chart', label: 'Biểu đồ', children: tab === 'chart' ? <MarketBoard prefs={prefs} onChange={updatePrefs} /> : null },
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
