import 'reflect-metadata';
import { MODULE_METADATA } from '@nestjs/common/constants';
import { FanpagesModule } from './fanpages.module';
import {
    FanpagePostsController,
    FanpageSnapshotsController,
    FanpageStatsController,
} from './fanpages.controller';
import { PERMISSION_KEY } from '../../common/decorators/require-permission.decorator';

const key = (C: { prototype: object }, n: string) => Reflect.getMetadata(PERMISSION_KEY, (C.prototype as Record<string, object>)[n]);

describe('GĐ4 - thứ tự đăng ký controller (X18)', () => {
    it('FanpageStatsController đứng TRƯỚC FanpagePostsController (fanpages/stats/posts vs fanpages/:fanpageId/posts)', () => {
        const list: unknown[] = Reflect.getMetadata(MODULE_METADATA.CONTROLLERS, FanpagesModule);
        expect(list.indexOf(FanpageStatsController)).toBeGreaterThan(-1);
        expect(list.indexOf(FanpageStatsController)).toBeLessThan(list.indexOf(FanpagePostsController));
    });
});

describe('GĐ4 - quyền khai báo đúng key đã seed', () => {
    it.each([[FanpageStatsController], [FanpageSnapshotsController]])('%p: mọi route có @RequirePermission', (C) => {
        const proto = C.prototype as unknown as Record<string, object>;
        for (const n of Object.getOwnPropertyNames(proto).filter((x) => x !== 'constructor')) {
            expect(Reflect.getMetadata(PERMISSION_KEY, proto[n])).toEqual(expect.any(String));
        }
    });
    it('stats = fanpage_stats.view; mục tiêu = fanpage_metrics.manage; xem = fanpages.view', () => {
        for (const n of ['growth', 'posts', 'topPosts']) expect(key(FanpageStatsController, n)).toBe('fanpage_stats.view');
        expect(key(FanpageSnapshotsController, 'setTarget')).toBe('fanpage_metrics.manage');
        for (const n of ['list', 'targets', 'heatmap']) expect(key(FanpageSnapshotsController, n)).toBe('fanpages.view');
    });
    it('số liệu định kỳ + bài đăng CHỈ XEM: không còn route nhập / sửa / xoá (kể cả Admin), trừ ghi chú của bài', () => {
        const names = (C: { prototype: object }) => Object.getOwnPropertyNames(C.prototype).filter((x) => x !== 'constructor');
        expect(names(FanpageSnapshotsController).sort()).toEqual(['heatmap', 'list', 'setTarget', 'targets']);
        expect(names(FanpagePostsController).sort()).toEqual(['list', 'updateNote']);
        expect(key(FanpagePostsController, 'updateNote')).toBe('fanpage_notes.manage');
    });
});