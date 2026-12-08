import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import { activityActorLabel } from './FanpageActivityTab';
import { FanpageBotScan, kpiReportHref, vnScanTime } from './FanpageBotScan';

vi.mock('next/link', () => ({ default: ({ href, children }: { href: string; children: React.ReactNode }) => <a href={href}>{children}</a> }));

describe('activityActorLabel', () => {
    it('bot -> "Bot quét Facebook"; thủ công -> tên người; thiếu người -> Hệ thống', () => {
        expect(activityActorLabel({ source: 'bot', actor: null })).toBe('Bot quét Facebook');
        expect(activityActorLabel({ source: 'manual', actor: { id: 1, name: 'Lan' } })).toBe('Lan');
        expect(activityActorLabel({ source: 'manual', actor: null })).toBe('Hệ thống');
    });
});

describe('FanpageBotScan', () => {
    const scan = { fanpageId: 7, reportDate: '2026-11-30', scannedAt: '2026-11-30T07:05:00.000Z', isFinal: false, clipCount: 5, totalViews: 12300, followers: 1000 };

    it('giờ VN (UTC+7) và link mở đúng ngày + Page ở Báo cáo KPI', () => {
        expect(vnScanTime(scan.scannedAt)).toBe('14:05 30/11');
        expect(kpiReportHref(scan)).toBe('/bao-cao-kpi-fanpage?date=2026-11-30&page=7');
    });
    it('có lần quét: hiện giờ, số clip, nhãn tạm và link Báo cáo KPI', () => {
        render(<FanpageBotScan scan={scan} />);
        expect(screen.getByText(/14:05 30\/11/)).toBeInTheDocument();
        expect(screen.getByText('tạm')).toBeInTheDocument();
        expect(screen.getByText(/5 clip/)).toBeInTheDocument();
        expect(screen.getByRole('link', { name: 'Xem Báo cáo KPI' })).toHaveAttribute('href', '/bao-cao-kpi-fanpage?date=2026-11-30&page=7');
    });
    it('chưa quét hôm nay -> ghi rõ; huy hiệu Kẹt / Đang kéo bù / Chưa có reel', () => {
        const { rerender } = render(<FanpageBotScan scan={scan} now={Date.parse('2026-12-02T03:00:00Z')} fill={{ kind: 'stuck', missingDays: 4, reason: 'x' }} />);
        expect(screen.getByText('chưa quét hôm nay')).toBeInTheDocument();
        expect(screen.getByText('Kẹt kéo bù (4 ngày)')).toBeInTheDocument();
        rerender(<FanpageBotScan scan={scan} now={Date.parse('2026-11-30T10:00:00Z')} fill={{ kind: 'filling' }} />);
        expect(screen.queryByText('chưa quét hôm nay')).toBeNull();
        expect(screen.getByText('Đang kéo bù')).toBeInTheDocument();
        rerender(<FanpageBotScan scan={undefined} fill={{ kind: 'no_reels', since: '2026-11-30T07:05:00.000Z' }} />);
        expect(screen.getByText('Chưa có reel')).toBeInTheDocument();
    });
    it('chưa quét -> "Bot chưa quét", không có link', () => {
        render(<FanpageBotScan scan={undefined} />);
        expect(screen.getByText('Bot chưa quét')).toBeInTheDocument();
        expect(screen.queryByRole('link')).toBeNull();
    });
});
