import 'reflect-metadata';
import { ROUTE_ARGS_METADATA } from '@nestjs/common/constants';
import { AttendanceExportController } from './attendance-export.controller';

/**
 * [AUDIT C-ATT-1] Controller export PHẢI đọc `request.permissionScope` (qua `@GetPermissionScope()`) và chuyển xuống
 * service. Trước bản sửa 2 route `GET /attendance-export/logs|summary` không có tham số scope -> service nhận
 * `undefined` -> bỏ qua lọc phòng ban -> Manager (scope 'department') tải được file Excel chấm công của MỌI phòng ban.
 */
describe('AttendanceExportController', () => {
  const makeRes = () => ({ set: jest.fn(), send: jest.fn() }) as any;
  const req = { user: { id: 5, role: 'manager' } };

  function setup() {
    const exportService = {
      exportAttendanceLogs: jest
        .fn()
        .mockResolvedValue({ buffer: Buffer.from('x'), filename: 'a.xlsx' }),
      exportAttendanceSummary: jest
        .fn()
        .mockResolvedValue({ buffer: Buffer.from('x'), filename: 'b.xlsx' }),
      exportMonthlyAttendance: jest.fn(),
    };
    return {
      controller: new AttendanceExportController(exportService as any),
      exportService,
    };
  }

  /** Số tham số route có decorator tham số (custom decorator nằm trong ROUTE_ARGS_METADATA dạng "<key>__customRouteArgs__"). */
  const customArgIndexes = (method: string): number[] => {
    const meta =
      Reflect.getMetadata(
        ROUTE_ARGS_METADATA,
        AttendanceExportController,
        method,
      ) ?? {};
    return Object.keys(meta)
      .filter((k) => k.includes('__customRouteArgs__'))
      .map((k) => meta[k].index as number);
  };

  it('[C-ATT-1] exportLogs: khai @GetPermissionScope() và chuyển scope xuống service', async () => {
    expect(customArgIndexes('exportLogs')).toContain(3);
    const { controller, exportService } = setup();
    await controller.exportLogs(
      { from: '2026-08-01', to: '2026-08-31' } as any,
      req,
      makeRes(),
      'department',
    );
    expect(exportService.exportAttendanceLogs).toHaveBeenCalledWith(
      expect.objectContaining({ from: '2026-08-01' }),
      5,
      'manager',
      'department',
    );
  });

  it('[C-ATT-1] exportSummary: khai @GetPermissionScope() và chuyển scope xuống service', async () => {
    expect(customArgIndexes('exportSummary')).toContain(3);
    const { controller, exportService } = setup();
    await controller.exportSummary(
      { from: '2026-08-01', to: '2026-08-31' } as any,
      req,
      makeRes(),
      'own',
    );
    expect(exportService.exportAttendanceSummary).toHaveBeenCalledWith(
      expect.objectContaining({ to: '2026-08-31' }),
      5,
      'manager',
      'own',
    );
  });

  // [AUDIT C-ATT-6] Không giới hạn độ dài khoảng ngày -> 1 request kéo cả bảng log vào RAM.
  it('[C-ATT-6] khoảng ngày > 366 ngày hoặc from > to -> 400, không gọi service', async () => {
    const { controller, exportService } = setup();
    await expect(
      controller.exportLogs(
        { from: '2015-01-01', to: '2030-12-31' } as any,
        req,
        makeRes(),
        'all',
      ),
    ).rejects.toThrow(/366/);
    await expect(
      controller.exportSummary(
        { from: '2026-09-01', to: '2026-08-01' } as any,
        req,
        makeRes(),
        'all',
      ),
    ).rejects.toThrow();
    expect(exportService.exportAttendanceLogs).not.toHaveBeenCalled();
    expect(exportService.exportAttendanceSummary).not.toHaveBeenCalled();
  });

  it('[C-ATT-6] đúng 1 năm (kể cả năm nhuận 366 ngày) vẫn xuất được', async () => {
    const { controller, exportService } = setup();
    await controller.exportSummary(
      { from: '2028-01-01', to: '2028-12-31' } as any,
      req,
      makeRes(),
      'all',
    );
    expect(exportService.exportAttendanceSummary).toHaveBeenCalledTimes(1);
  });

  it('vẫn bắt buộc from/to', async () => {
    const { controller, exportService } = setup();
    await expect(
      controller.exportLogs({} as any, req, makeRes(), 'all'),
    ).rejects.toThrow();
    expect(exportService.exportAttendanceLogs).not.toHaveBeenCalled();
  });
});
