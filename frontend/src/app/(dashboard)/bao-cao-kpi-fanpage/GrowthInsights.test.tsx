import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { GroupTable, QualityCell } from './GrowthInsights';

vi.mock('@/lib/api/fanpage-kpi.api', () => ({ fanpageKpiApi: { getPageLinks: vi.fn(async () => ({ pages: [] })) } }));
const wrap = (ui: React.ReactNode) => render(<QueryClientProvider client={new QueryClient()}>{ui}</QueryClientProvider>);

describe('Thống kê nâng cao', () => {
  it('chất lượng clip: view trung vị, tương tác, cảnh báo ngắn', () => {
    wrap(<QualityCell q={{ medianViews: 1200, engagementRate: 4.5, viewChangePct: -60, viewDrop: true, followerDrop: true }} />);
    expect(screen.getByText(/1\.200 view · 4,5% tương tác/)).toBeInTheDocument();
    expect(screen.getByText('View giảm mạnh')).toBeInTheDocument();
    expect(screen.getByText('Follower giảm')).toBeInTheDocument();
  });
  it('theo người phụ trách: tỷ lệ đạt + so với kỳ trước', () => {
    wrap(
      <GroupTable
        label="Người phụ trách"
        rows={[{ id: 7, name: 'Lan', pages: 3, kpiDays: 20, passedDays: 15, passRate: 75, passRateDiff: 10, clips: 60, views: 90000, viewsDiffPct: -5, medianViews: 1400 }]}
      />,
    );
    expect(screen.getByText('Lan')).toBeInTheDocument();
    expect(screen.getByText('75%')).toBeInTheDocument();
    expect(screen.getByText(/▲ \+10 điểm/)).toBeInTheDocument();
    expect(screen.getByText(/▼ -5%/)).toBeInTheDocument();
  });
});
