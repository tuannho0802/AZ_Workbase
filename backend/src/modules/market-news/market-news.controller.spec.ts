import { HttpException } from '@nestjs/common';
import { PERMISSION_KEY } from '../../common/decorators/require-permission.decorator';
import { MarketNewsController } from './market-news.controller';
import { MarketNewsCronController } from './market-news-cron.controller';
import { readFileSync } from 'fs';
import { join } from 'path';

const perm = (name: keyof MarketNewsController) => Reflect.getMetadata(PERMISSION_KEY, MarketNewsController.prototype[name]);

describe('MarketNewsController - phân quyền', () => {
  it('xem (tin / lịch / trạng thái) = market_news.view; đồng bộ tay = market_news.sync', () => {
    expect(perm('list')).toBe('market_news.view');
    expect(perm('calendar')).toBe('market_news.view');
    expect(perm('status')).toBe('market_news.view');
    expect(perm('sync')).toBe('market_news.sync');
  });

  it('đồng bộ tay ghi audit SYNC_MARKET_NEWS', async () => {
    const service = { syncAll: jest.fn().mockResolvedValue({ news: { status: 'success' } }) };
    const audit = { logActionAsync: jest.fn() };
    const c = new MarketNewsController(service as never, audit as never);
    await c.sync({ user: { id: 3 } });
    expect(service.syncAll).toHaveBeenCalledWith('manual');
    expect(audit.logActionAsync).toHaveBeenCalledWith(3, 'SYNC_MARKET_NEWS', 'market_news', 0, null, { news: { status: 'success' } });
  });
});

describe('MarketNewsCronController', () => {
  const OLD = process.env.CRON_SECRET;
  afterEach(() => (process.env.CRON_SECRET = OLD));

  it('sai / thiếu secret -> 401, không chạy', () => {
    process.env.CRON_SECRET = 's3cret';
    const service = { syncAll: jest.fn() };
    const c = new MarketNewsCronController(service as never);
    expect(() => c.sync('Bearer sai')).toThrow(HttpException);
    expect(() => c.sync(undefined, undefined)).toThrow(HttpException);
    expect(service.syncAll).not.toHaveBeenCalled();
  });

  it('mode=daily -> kèm dọn dữ liệu cũ; mặc định (lượt 12 tiếng) không dọn', async () => {
    process.env.CRON_SECRET = 's3cret';
    const service = { syncAll: jest.fn().mockResolvedValue({}) };
    const c = new MarketNewsCronController(service as never);
    await c.sync('Bearer s3cret', undefined, 'daily');
    await c.sync(undefined, 's3cret');
    expect(service.syncAll).toHaveBeenNthCalledWith(1, 'cron_daily', { cleanup: true });
    expect(service.syncAll).toHaveBeenNthCalledWith(2, 'cron', { cleanup: false });
  });
});

describe('Lịch chạy + quyền mặc định (cấu hình)', () => {
  const root = join(__dirname, '../../..');
  it('vercel.json có cron hằng ngày 06:00 VN (23:00 UTC) gọi mode=daily', () => {
    const crons = JSON.parse(readFileSync(join(root, 'vercel.json'), 'utf8')).crons as Array<{ path: string; schedule: string }>;
    expect(crons).toContainEqual({ path: '/api/market-news-cron/sync?mode=daily', schedule: '0 23 * * *' });
  });

  it('GitHub Actions gọi đồng bộ mỗi 12 tiếng (2 lượt / ngày)', () => {
    const wf = readFileSync(join(root, '../.github/workflows/market-news-sync.yml'), 'utf8');
    expect(wf).toMatch(/cron: '\d+ 5,17 \* \* \*'/);
    expect(wf).toContain('/market-news-cron/sync');
    // Tường lửa Vercel hay chặn IP máy chủ GitHub (429 / 403 + x-vercel-mitigated) -> header bypass + thử lại.
    expect(wf).toContain('x-vercel-protection-bypass: $BYPASS');
    expect(wf).toContain('secrets.VERCEL_AUTOMATION_BYPASS_SECRET');
    expect(wf).toMatch(/for attempt in 1 2 3/);
    expect(wf).toContain('::warning::Chưa cài secret');
  });

  it('migration: view mở mọi role + chặn phòng ban Media (trừ admin); sync chỉ admin', () => {
    const sql = readFileSync(join(root, 'src/database/migrations/1786544000000-CreateMarketNews.ts'), 'utf8');
    expect(sql).toMatch(/'none', d\.id[\s\S]*market_news\.view' AND r\.code <> 'admin' AND LOWER\(d\.name\) LIKE '%media%'/);
    expect(sql).toMatch(/r\.code = 'admin' AND p\.key = 'market_news\.sync'/);
  });
});
