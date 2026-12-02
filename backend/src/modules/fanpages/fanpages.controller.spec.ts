import 'reflect-metadata';
import * as fs from 'fs';
import * as path from 'path';
import * as controllers from './fanpages.controller';
import { FanpagesController, FanpageHealthStatusesController, FanpagePostsController, FanpageStatsController } from './fanpages.controller';
import { PERMISSION_KEY } from '../../common/decorators/require-permission.decorator';

describe('FanpagesController - thứ tự route (X18)', () => {
    const proto = FanpagesController.prototype as unknown as Record<string, unknown>;
    const order = Object.getOwnPropertyNames(proto).filter((n) => n !== 'constructor');
    const path = (n: string) => Reflect.getMetadata('path', proto[n] as object) as string;
    const method = (n: string) => Reflect.getMetadata('method', proto[n] as object) as number;

    it('mọi route GET tĩnh khai TRƯỚC GET :id (tránh ParseIntPipe bắt chữ "overview")', () => {
        const getIdx = order.findIndex((n) => method(n) === 0 && path(n) === ':id');
        expect(getIdx).toBeGreaterThan(-1);
        for (const staticPath of ['overview', 'today', 'owner-options', 'export']) {
            const i = order.findIndex((n) => method(n) === 0 && path(n) === staticPath);
            expect(i).toBeGreaterThan(-1);
            expect(i).toBeLessThan(getIdx);
        }
    });
    it('archive/unarchive khai trước PATCH :id', () => {
        const patchIdx = order.findIndex((n) => path(n) === ':id' && method(n) === 4);
        for (const p of [':id/archive', ':id/unarchive']) {
            expect(order.findIndex((n) => path(n) === p)).toBeLessThan(patchIdx);
        }
    });
});

describe('Quyền khai báo trên route (mọi route phải có @RequirePermission)', () => {
    it.each([[FanpagesController], [FanpageHealthStatusesController]])('%p', (C) => {
        const proto = C.prototype as unknown as Record<string, object>;
        for (const name of Object.getOwnPropertyNames(proto).filter((n) => n !== 'constructor')) {
            expect(Reflect.getMetadata(PERMISSION_KEY, proto[name])).toEqual(expect.any(String));
        }
    });
    it('key mới đúng như migration seed', () => {
        const key = (C: { prototype: object }, n: string) => Reflect.getMetadata(PERMISSION_KEY, (C.prototype as Record<string, object>)[n]);
        expect(key(FanpagesController, 'overview')).toBe('fanpages.view');
        expect(key(FanpagesController, 'today')).toBe('fanpages.view');
        expect(key(FanpagesController, 'history')).toBe('fanpages.view');
        expect(key(FanpagesController, 'archive')).toBe('fanpages.edit');
        expect(key(FanpagesController, 'unarchive')).toBe('fanpages.edit');
        for (const n of ['create', 'update', 'lock', 'unlock']) expect(key(FanpageHealthStatusesController, n)).toBe('fanpage_statuses.manage');
        expect(key(FanpageHealthStatusesController, 'findAll')).toBe('fanpages.view');
    });
});

describe('GĐ6 - quyền khai báo (B4, B5, A4, E5a)', () => {
    const k = (C: { prototype: unknown }, n: string) => Reflect.getMetadata('permission', (C.prototype as Record<string, object>)[n]);
    it('export = fanpages.export; rankings = fanpage_rankings.view; bài đăng chỉ còn xem', () => {
        expect(k(FanpagesController, 'exportExcel')).toBe('fanpages.export');
        expect(k(FanpageStatsController, 'rankingsReport')).toBe('fanpage_rankings.view');
        expect(k(FanpagePostsController, 'list')).toBe('fanpages.view');
        expect((FanpagePostsController.prototype as unknown as Record<string, unknown>).bulkCreate).toBeUndefined();
    });
    it('Loại bài đã bỏ hẳn: không còn controller / route, có migration xoá bảng + cột + quyền', () => {
        expect((controllers as Record<string, unknown>).FanpagePostTypesController).toBeUndefined();
        const dir = path.resolve(__dirname, '../../database/migrations');
        const m = fs.readdirSync(dir).filter((n) => /RemoveFanpagePostTypes/.test(n)).map((n) => fs.readFileSync(path.join(dir, n), 'utf8')).join('\n');
        expect(m).toContain('DROP TABLE `fanpage_post_types`');
        expect(m).toContain('DROP COLUMN `post_type_id`');
        expect(m).toContain("'fanpage_post_types.manage'");
    });
});

describe('Team Fanpage - quyền', () => {
    const k = (C: { prototype: unknown }, n: string) => Reflect.getMetadata('permission', (C.prototype as Record<string, object>)[n]);
    it('xem team = fanpages.view; phân team / thêm / sửa / xoá = fanpage_teams.manage (mặc định chỉ Admin); so sánh team = fanpage_stats.view', () => {
        const C = (controllers as Record<string, { prototype: unknown }>).FanpageTeamsController;
        expect(k(C, 'findAll')).toBe('fanpages.view');
        for (const n of ['userOptions', 'create', 'update', 'remove']) expect(k(C, n)).toBe('fanpage_teams.manage');
        expect(k(FanpageStatsController, 'teams')).toBe('fanpage_stats.view');
        const dir = path.resolve(__dirname, '../../database/migrations');
        const m = fs.readdirSync(dir).filter((n) => /CreateFanpageTeams/.test(n)).map((n) => fs.readFileSync(path.join(dir, n), 'utf8')).join('\n');
        // Chỉ seed cho role admin.
        expect(m).toContain("WHERE r.code = 'admin'");
        expect(m).not.toMatch(/r\.code = '(assistant|manager|employee)'/);
        expect(m).toContain("('Team A'");
        expect(m).toContain('UQ_fanpage_team_members_user');
    });
});
