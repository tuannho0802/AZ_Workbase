import 'reflect-metadata';
import * as fs from 'fs';
import * as path from 'path';
import { PERMISSION_KEY } from '../../common/decorators/require-permission.decorator';
import { PeriodicTaskSupervisorsController } from './periodic-task-supervisors.controller';

describe('Người giám sát Task: hợp đồng permission', () => {
  const proto = PeriodicTaskSupervisorsController.prototype as unknown as Record<string, object>;
  const routes = Object.getOwnPropertyNames(proto).filter((n) => n !== 'constructor');

  it('MỌI route cần periodic_task_supervisors.manage', () => {
    expect(routes.sort()).toEqual(['checkAccess', 'list', 'remove', 'upsert']);
    for (const n of routes) expect(Reflect.getMetadata(PERMISSION_KEY, proto[n])).toBe('periodic_task_supervisors.manage');
  });

  it('key seed bằng migration (chỉ role admin) + có nhãn ở trang Phân quyền + nhãn Audit ở FE', () => {
    const dir = path.resolve(__dirname, '../../database/migrations');
    const seed = fs.readdirSync(dir).filter((f) => /CreatePeriodicTaskSupervisors/.test(f)).map((f) => fs.readFileSync(path.join(dir, f), 'utf8')).join('\n');
    expect(seed).toContain("'periodic_task_supervisors.manage'");
    expect(seed).toMatch(/r\.code = 'admin'/);
    const fe = path.resolve(__dirname, '../../../../frontend/src/lib');
    expect(fs.readFileSync(path.join(fe, 'permissions/resource-labels.ts'), 'utf8')).toMatch(/\bperiodic_task_supervisors\s*:/);
    const auditMeta = fs.readFileSync(path.join(fe, 'api/audit-meta.ts'), 'utf8');
    for (const a of ['CREATE_TASK_SUPERVISOR', 'UPDATE_TASK_SUPERVISOR', 'DELETE_TASK_SUPERVISOR']) expect(auditMeta).toContain(a);
  });
});
