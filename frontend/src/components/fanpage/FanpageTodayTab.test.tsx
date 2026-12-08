import { describe, expect, it, vi } from 'vitest';
import { fireEvent, render, screen } from '@testing-library/react';
import { FanpageTodayTab, shortDate } from './FanpageTodayTab';

const item = (id: number, name: string, cadence: Record<string, unknown> = {}) => ({
  id,
  name,
  url: `https://fb.com/${id}`,
  platform: { id: 1, name: 'Facebook', color: '#1677ff', isActive: true },
  ownerId: null,
  owners: [],
  health: null,
  lastPostDate: null,
  posts30d: 0,
  isTracked: true,
  cadence: { state: 'ok', daysSinceLastPost: 1, weekCount: 1, target: null, streak: 0, postedToday: false, postedYesterday: false, ...cadence },
});

vi.mock('@/lib/hooks/useFanpages', () => ({
  useFanpageToday: () => ({
    isLoading: false,
    today: {
      today: '2026-12-08',
      yesterday: '2026-12-07',
      lastBotScanAt: '2026-12-08T02:05:00.000Z',
      daysLeftInWeek: 6,
      needAction: [item(1, 'Im lặng A', { state: 'silent', daysSinceLastPost: 9 })],
      postedYesterday: [item(2, 'Đã đăng B', { postedYesterday: true, postedToday: true })],
      ok: [item(3, 'Ổn C')],
      counts: { needAction: 1, postedYesterday: 1, ok: 1 },
    },
  }),
}));

describe('Tab Hôm nay', () => {
  it('"Đã đăng hôm qua (07/12/26)" thay "Đã đăng hôm nay"; bấm ô tóm tắt để xem nhóm; giờ bot quét gần nhất', () => {
    expect(shortDate('2026-12-07')).toBe('07/12/26');
    render(<FanpageTodayTab enabled onOpenDetail={() => {}} />);
    expect(screen.getAllByText('Đã đăng hôm qua (07/12/26)').length).toBeGreaterThan(0);
    expect(screen.queryByText(/Đã đăng hôm nay/)).toBeNull();
    expect(screen.getByText('Im lặng A')).toBeInTheDocument();
    expect(screen.getByText(/Bot quét gần nhất: 09:05 08\/12/)).toBeInTheDocument();
    fireEvent.click(screen.getAllByText('Đã đăng hôm qua (07/12/26)')[0]);
    expect(screen.getByText('Đã đăng B')).toBeInTheDocument();
    expect(screen.getByText('Hôm nay có bài')).toBeInTheDocument();
  });
});
