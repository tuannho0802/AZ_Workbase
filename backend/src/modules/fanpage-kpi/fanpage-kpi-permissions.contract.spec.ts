import 'reflect-metadata';
import * as fs from 'fs';
import * as path from 'path';
import { PERMISSION_KEY } from '../../common/decorators/require-permission.decorator';
import { FanpageKpiController } from './fanpage-kpi.controller';

/**
 * Báo cáo KPI Fanpage dùng bảng Phân quyền (không còn hardcode role admin):
 * mọi route Admin phải khai @RequirePermission, key phải được seed bằng migration và có nhãn ở trang Phân quyền.
 */
describe('Fanpage KPI: hợp đồng permission', () => {
  const proto = FanpageKpiController.prototype as unknown as Record<string, object>;
  const routes = Object.getOwnPropertyNames(proto).filter((n) => n !== 'constructor');
  const keys = new Set(routes.map((n) => Reflect.getMetadata(PERMISSION_KEY, proto[n]) as string | undefined));

  it('mọi route có @RequirePermission fanpage_kpi.*', () => {
    for (const n of routes) expect(Reflect.getMetadata(PERMISSION_KEY, proto[n])).toMatch(/^fanpage_kpi\.(view|manage)$/);
  });

  it('xem báo cáo = view, đổi cài đặt / quét = manage', () => {
    const k = (n: string) => Reflect.getMetadata(PERMISSION_KEY, proto[n]);
    expect(k('report')).toBe('fanpage_kpi.view');
    expect(k('lastScans')).toBe('fanpage_kpi.view');
    expect(k('updateSettings')).toBe('fanpage_kpi.manage');
    expect(k('requestScan')).toBe('fanpage_kpi.manage');
    expect(k('cancelScan')).toBe('fanpage_kpi.manage');
  });

  it('key đã seed trong migration và có nhãn resource', () => {
    const dir = path.resolve(__dirname, '../../database/migrations');
    const seed = fs
      .readdirSync(dir)
      .filter((f) => /SeedFanpageKpiPermissions/.test(f))
      .map((f) => fs.readFileSync(path.join(dir, f), 'utf8'))
      .join('\n');
    for (const key of keys) expect(seed).toContain(`'${key}'`);
    const labels = fs.readFileSync(path.resolve(__dirname, '../../../../frontend/src/lib/permissions/resource-labels.ts'), 'utf8');
    expect(labels).toMatch(/\bfanpage_kpi\s*:/);
  });
});
