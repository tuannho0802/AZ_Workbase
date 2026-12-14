'use client';

import { Button, Checkbox, Popover, Segmented, Select, Space, Typography } from 'antd';
import { EyeOutlined } from '@ant-design/icons';
import type { ReactNode } from 'react';
import { useResolvedThemeMode } from '@/lib/hooks/useResolvedThemeMode';
import { useIsMobile } from '@/lib/hooks/useIsMobile';
import { useViewMode } from '@/lib/hooks/useViewMode';
import { CHART_INTERVALS, CHART_SYMBOLS } from '@/lib/market-news/market-news.util';
import {
  DEFAULT_MARKET_PREFS,
  MARKET_WIDGET_LABELS,
  MARKET_WIDGETS,
  NEWS_FEED_LABELS,
  NEWS_FEED_MODES,
  SCREENER_MARKET_LABELS,
  SCREENER_MARKETS,
  type MarketPrefs,
  type MarketWidget,
} from '@/lib/market-news/market-prefs';
import {
  TV_SCRIPTS,
  TV_EXTRA_SCRIPTS,
  MINI_SYMBOLS,
  TV_WC,
  tvAdvancedChartAttrs,
  tvMarketOverviewConfig,
  tvMiniChartAttrs,
  tvNewsConfig,
  tvScreenerConfig,
  tvTickerAttrs,
  tvWatchlistConfig,
  tvSymbolInfoConfig,
  tvTechnicalConfig,
  tvEventsConfig,
  tvCrossRatesConfig,
  tvForexHeatmapConfig,
  tvCryptoHeatmapConfig,
  tvStockHeatmapConfig,
} from '@/lib/market-news/tradingview';
import { TvElement } from './TvElement';
import { TV_FILL_CSS, TvWidget } from './TvWidget';

function Section({ title, extra, children }: { title: string; extra?: ReactNode; children: ReactNode }) {
  return (
    <div style={{ minWidth: 0 }}>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 }}>
        <Typography.Text strong>{title}</Typography.Text>
        {extra}
      </div>
      {children}
    </div>
  );
}

/**
 * Tab "Biểu đồ": các widget TradingView (Ticker, Mini chart, Thông tin mã, Biểu đồ nâng cao, Danh sách theo dõi, Phân
 * tích kỹ thuật, Lịch kinh tế, Tổng quan thị trường, Tin, Tỷ giá chéo, Bản đồ nhiệt Forex / Crypto / Cổ phiếu, Screener). Bật / tắt từng widget ở nút "Hiển thị"; lựa chọn cuối cùng được nhớ (localStorage - xem market-prefs.ts).
 */
export function MarketBoard({ prefs, onChange }: { prefs: MarketPrefs; onChange: (patch: Partial<MarketPrefs>) => void }) {
  const theme = useResolvedThemeMode();
  const isMobile = useIsMobile();
  const view = useViewMode();
  const on = prefs.widgets;
  const visibleCount = MARKET_WIDGETS.filter((k) => on[k]).length;
  const chartHeight = view === 'mobile' ? 460 : view === 'tablet' ? 560 : 'max(520px, calc(100vh - 360px))';
  const boxHeight = view === 'mobile' ? 440 : 480;
  const setWidgets = (keys: MarketWidget[]) => onChange({ widgets: Object.fromEntries(MARKET_WIDGETS.map((k) => [k, keys.includes(k)])) as MarketPrefs['widgets'] });

  const visibility = (
    <div style={{ minWidth: view === 'mobile' ? 220 : 420 }}>
      <Checkbox.Group
        style={{ display: 'grid', gridTemplateColumns: view === 'mobile' ? '1fr' : '1fr 1fr', gap: '6px 16px' }}
        value={MARKET_WIDGETS.filter((k) => on[k])}
        onChange={(v) => setWidgets(v as MarketWidget[])}
        options={MARKET_WIDGETS.map((k) => ({ value: k, label: MARKET_WIDGET_LABELS[k] }))}
      />
      <div style={{ display: 'flex', justifyContent: 'space-between', marginTop: 10 }}>
        <Button size="small" type="link" style={{ padding: 0 }} onClick={() => setWidgets([...MARKET_WIDGETS])}>
          Hiện tất cả
        </Button>
        <Button size="small" type="link" style={{ padding: 0 }} onClick={() => onChange({ widgets: { ...DEFAULT_MARKET_PREFS.widgets }, symbol: DEFAULT_MARKET_PREFS.symbol, interval: DEFAULT_MARKET_PREFS.interval, newsFeed: DEFAULT_MARKET_PREFS.newsFeed, screenerMarket: DEFAULT_MARKET_PREFS.screenerMarket })}>
          Về mặc định
        </Button>
      </div>
    </div>
  );

  const chartControls = (
    <Space wrap size={8}>
      <Select value={prefs.symbol} onChange={(symbol) => onChange({ symbol })} style={{ width: isMobile ? 170 : 200 }} options={CHART_SYMBOLS.map((s) => ({ value: s.value, label: s.label }))} aria-label="Mã giao dịch" />
      {isMobile ? (
        <Select value={prefs.interval} onChange={(interval) => onChange({ interval })} style={{ width: 110 }} options={CHART_INTERVALS.map((i) => ({ value: i.value, label: i.label }))} aria-label="Khung thời gian" />
      ) : (
        <Segmented value={prefs.interval} onChange={(v) => onChange({ interval: String(v) })} options={CHART_INTERVALS.map((i) => ({ value: i.value, label: i.label }))} />
      )}
    </Space>
  );

  const twoCols = (a: boolean, b: boolean, aFr = '1fr', bCol = '1fr') =>
    isMobile || !(a && b) ? 'minmax(0, 1fr)' : `minmax(0, ${aFr}) ${bCol === '1fr' ? 'minmax(0, 1fr)' : bCol}`;

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 16, width: '100%', minWidth: 0 }}>
      <style>{TV_FILL_CSS}</style>
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8, alignItems: 'center', justifyContent: 'space-between' }}>
        {on.chart ? chartControls : <span />}
        <Popover trigger="click" placement="bottomRight" title="Hiển thị widget" content={visibility}>
          <Button icon={<EyeOutlined />}>
            Hiển thị ({visibleCount}/{MARKET_WIDGETS.length})
          </Button>
        </Popover>
      </div>

      {visibleCount === 0 && <Typography.Text type="secondary">Đã ẩn hết widget - bấm nút Hiển thị để bật lại.</Typography.Text>}

      {on.ticker && <TvElement key={`tick-${view}`} testId="tv-ticker" label="dải giá" tag={TV_WC.ticker.tag} src={TV_WC.ticker.src} attrs={tvTickerAttrs(theme)} height={isMobile ? 56 : 72} />}

      {on.mini && (
        <div data-testid="tv-mini-strip" style={{ display: 'grid', gap: 12, gridTemplateColumns: view === 'mobile' ? 'repeat(2, minmax(0, 1fr))' : 'repeat(auto-fit, minmax(200px, 1fr))' }}>
          {MINI_SYMBOLS.map((s) => (
            <TvElement key={`mini-${s}-${view}`} testId={`tv-mini-${s}`} label={`mini chart ${s}`} tag={TV_WC.mini.tag} src={TV_WC.mini.src} attrs={tvMiniChartAttrs(s, theme)} height={view === 'mobile' ? 170 : 200} />
          ))}
        </div>
      )}

      {on.symbolInfo && (
        <TvWidget key={`symbol-info-${prefs.symbol}-${view}`} testId="tv-symbol-info" src={TV_EXTRA_SCRIPTS.symbolInfo} config={tvSymbolInfoConfig(prefs.symbol, theme)} height={view === 'mobile' ? 230 : 190} />
      )}

      {(on.chart || on.watchlist) && (
        <div style={{ display: 'grid', gap: 16, gridTemplateColumns: twoCols(on.chart, on.watchlist, '1fr', '340px') }}>
          {on.chart && (
            <Section title={`Biểu đồ ${CHART_SYMBOLS.find((x) => x.value === prefs.symbol)?.label ?? ''}`}>
              <TvElement key={`chart-${view}`} testId="tv-chart" label="biểu đồ" tag={TV_WC.chart.tag} src={TV_WC.chart.src} attrs={tvAdvancedChartAttrs(prefs.symbol, prefs.interval, theme, { compact: view === 'mobile' })} height={chartHeight} />
            </Section>
          )}
          {on.watchlist && (
            <Section title="Danh sách theo dõi">
              <TvWidget key={`watchlist-${view}`} testId="tv-watchlist" src={TV_SCRIPTS.watchlist} config={tvWatchlistConfig(theme)} height={on.chart && !isMobile ? chartHeight : boxHeight} />
            </Section>
          )}
        </div>
      )}

      {(on.technical || on.events) && (
        <div style={{ display: 'grid', gap: 16, gridTemplateColumns: twoCols(on.technical, on.events) }}>
          {on.technical && (
            <Section title={`Phân tích kỹ thuật ${CHART_SYMBOLS.find((x) => x.value === prefs.symbol)?.label ?? ''}`}>
              <TvWidget key={`technical-${view}`} testId="tv-technical" src={TV_EXTRA_SCRIPTS.technical} config={tvTechnicalConfig(prefs.symbol, prefs.interval, theme)} height={boxHeight} />
            </Section>
          )}
          {on.events && (
            <Section title="Lịch kinh tế TradingView">
              <TvWidget key={`events-${view}`} testId="tv-events" src={TV_EXTRA_SCRIPTS.events} config={tvEventsConfig(theme)} height={boxHeight} />
            </Section>
          )}
        </div>
      )}

      {(on.overview || on.news) && (
        <div style={{ display: 'grid', gap: 16, gridTemplateColumns: twoCols(on.overview, on.news) }}>
          {on.overview && (
            <Section title="Tổng quan thị trường">
              <TvWidget key={`overview-${view}`} testId="tv-overview" src={TV_SCRIPTS.overview} config={tvMarketOverviewConfig(theme)} height={boxHeight} />
            </Section>
          )}
          {on.news && (
            <Section
              title="Tin TradingView"
              extra={
                <Select
                  size="small"
                  value={prefs.newsFeed}
                  onChange={(newsFeed) => onChange({ newsFeed })}
                  style={{ width: 160 }}
                  options={NEWS_FEED_MODES.map((m) => ({ value: m, label: NEWS_FEED_LABELS[m] }))}
                  aria-label="Nguồn tin TradingView"
                />
              }
            >
              <TvWidget key={`news-${view}`} testId="tv-news" src={TV_SCRIPTS.news} config={tvNewsConfig(prefs.newsFeed, prefs.symbol, theme)} height={boxHeight} />
            </Section>
          )}
        </div>
      )}

      {(on.crossRates || on.forexHeatmap) && (
        <div style={{ display: 'grid', gap: 16, gridTemplateColumns: twoCols(on.crossRates, on.forexHeatmap) }}>
          {on.crossRates && (
            <Section title="Tỷ giá chéo Forex">
              <TvWidget key={`cross-${view}`} testId="tv-cross-rates" src={TV_EXTRA_SCRIPTS.crossRates} config={tvCrossRatesConfig(theme)} height={view === 'mobile' ? 360 : 400} />
            </Section>
          )}
          {on.forexHeatmap && (
            <Section title="Bản đồ nhiệt Forex">
              <TvWidget key={`fx-heat-${view}`} testId="tv-forex-heatmap" src={TV_EXTRA_SCRIPTS.forexHeatmap} config={tvForexHeatmapConfig(theme)} height={view === 'mobile' ? 360 : 400} />
            </Section>
          )}
        </div>
      )}

      {(on.cryptoHeatmap || on.stockHeatmap) && (
        <div style={{ display: 'grid', gap: 16, gridTemplateColumns: twoCols(on.cryptoHeatmap, on.stockHeatmap) }}>
          {on.cryptoHeatmap && (
            <Section title="Bản đồ nhiệt Crypto">
              <TvWidget key={`crypto-heat-${view}`} testId="tv-crypto-heatmap" src={TV_EXTRA_SCRIPTS.cryptoHeatmap} config={tvCryptoHeatmapConfig(theme)} height={view === 'mobile' ? 420 : 500} />
            </Section>
          )}
          {on.stockHeatmap && (
            <Section title="Bản đồ nhiệt cổ phiếu Mỹ (S&P 500)">
              <TvWidget key={`stock-heat-${view}`} testId="tv-stock-heatmap" src={TV_EXTRA_SCRIPTS.stockHeatmap} config={tvStockHeatmapConfig(theme)} height={view === 'mobile' ? 420 : 500} />
            </Section>
          )}
        </div>
      )}

      {on.screener && (
        <Section
          title="Bộ lọc thị trường (Screener)"
          extra={
            <Segmented
              size="small"
              value={prefs.screenerMarket}
              onChange={(v) => onChange({ screenerMarket: v as MarketPrefs['screenerMarket'] })}
              options={SCREENER_MARKETS.map((m) => ({ value: m, label: SCREENER_MARKET_LABELS[m] }))}
            />
          }
        >
          <TvWidget key={`screener-${view}`} testId="tv-screener" src={TV_SCRIPTS.screener} config={tvScreenerConfig(prefs.screenerMarket, theme)} height={isMobile ? 460 : 520} />
        </Section>
      )}

      <Typography.Text type="secondary" style={{ fontSize: 12 }}>
        Các widget do TradingView cung cấp (dữ liệu trực tiếp từ TradingView, không lưu ở hệ thống).
      </Typography.Text>
    </div>
  );
}
