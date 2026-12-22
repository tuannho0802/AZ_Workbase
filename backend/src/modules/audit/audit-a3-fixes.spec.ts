import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { FindOperator } from 'typeorm';
import { AuditService, escapeLike } from './audit.service';
import {
  AUDIT_BULK_DELETE_MAX_IDS,
  BulkDeleteAuditLogsDto,
  UpdateAuditSettingsDto,
} from './dto/audit-cleanup.dto';
import { RETENTION_PROTECTED_AUDIT_ACTIONS } from '../retention/retention.constants';

/**
 * [AUDIT A3] Các lỗi tìm thấy khi rà soát module audit (xem FINDINGS-a3.md).
 * Mỗi test FAIL trên code trước khi sửa, PASS sau khi sửa.
 */

const errorsOf = async <T extends object>(cls: new () => T, body: object) =>
  (await validate(plainToInstance(cls, body))).map((e) => e.property);

function makeService(repo: Record<string, unknown>) {
  const svc = new AuditService(repo as never, {} as never);
  const logAction = jest.spyOn(svc, 'logAction').mockResolvedValue(undefined);
  return { svc, logAction };
}

describe('[A3] customerSearch: escape ký tự đại diện LIKE', () => {
  function fakeQb() {
    const calls: Array<{ sql: string; params?: Record<string, unknown> }> = [];
    const qb: Record<string, jest.Mock> = {
      select: jest.fn().mockReturnThis(),
      leftJoinAndSelect: jest.fn().mockReturnThis(),
      leftJoinAndMapOne: jest.fn().mockReturnThis(),
      orderBy: jest.fn().mockReturnThis(),
      andWhere: jest.fn(),
      offset: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      getManyAndCount: jest.fn().mockResolvedValue([[], 0]),
    };
    qb.andWhere.mockImplementation(
      (sql: string, params?: Record<string, unknown>) => {
        calls.push({ sql, params });
        return qb;
      },
    );
    return { qb, calls };
  }

  it('escapeLike: %, _ và \\ được escape; chữ thường giữ nguyên', () => {
    expect(escapeLike('100%')).toBe('100\\%');
    expect(escapeLike('Nguyen_A')).toBe('Nguyen\\_A');
    expect(escapeLike('a\\b')).toBe('a\\\\b');
    expect(escapeLike('Trần Thị B')).toBe('Trần Thị B');
  });

  it('gõ "%" không còn khớp MỌI khách hàng (tham số LIKE đã escape)', async () => {
    const { qb, calls } = fakeQb();
    const { svc } = makeService({
      createQueryBuilder: jest.fn().mockReturnValue(qb),
    });
    await svc.getLogs({ page: 1, limit: 20, customerSearch: '%' });
    const like = calls.find((c) => c.sql.includes('LIKE'));
    expect(like?.params).toEqual({ customerSearch: '%\\%%' });
  });
});

describe('[A3] cleanupByDateRange (DELETE /audit-logs/cleanup)', () => {
  it('count trả về = số dòng THỰC SỰ đã xoá (affected), không phải COUNT chạy trước đó', async () => {
    // Giữa COUNT và DELETE có log mới ghi vào khoảng ngày -> COUNT (5) lệch với số thật đã xoá (7).
    const repo = {
      count: jest.fn().mockResolvedValue(5),
      delete: jest.fn().mockResolvedValue({ affected: 7, raw: {} }),
    };
    const { svc, logAction } = makeService(repo);
    const res = await svc.cleanupByDateRange('2020-01-01', '2020-01-31', 1);
    expect(res).toEqual({ success: true, count: 7 });
    expect(logAction).toHaveBeenCalledWith(
      1,
      'ADMIN_CLEANUP_AUDIT_LOGS',
      'audit_log',
      0,
      expect.objectContaining({ count: 7 }),
      null,
    );
  });

  it('KHÔNG xoá sự kiện bảo mật (đồng bộ với cleanup-ranges mặc định và job Retention)', async () => {
    const repo = {
      count: jest.fn().mockResolvedValue(0),
      delete: jest.fn().mockResolvedValue({ affected: 0, raw: {} }),
    };
    const { svc } = makeService(repo);
    await svc.cleanupByDateRange('2020-01-01', '2020-01-31', 1);
    const [where] = repo.delete.mock.calls[0] as [Record<string, unknown>];
    const action = where.action as FindOperator<unknown>;
    expect(action).toBeInstanceOf(FindOperator);
    expect(action.type).toBe('not');
    expect(action.child?.type).toBe('in');
    expect(action.value).toEqual(RETENTION_PROTECTED_AUDIT_ACTIONS);
  });
});

describe('[A3] bulkDelete', () => {
  it('trả về số dòng thực sự đã xoá (ID không tồn tại / đã bị xoá bởi người khác không được tính)', async () => {
    const repo = {
      delete: jest.fn().mockResolvedValue({ affected: 2, raw: {} }),
    };
    const { svc, logAction } = makeService(repo);
    const res = await svc.bulkDelete([1, 2, 3], 9);
    expect(res).toEqual({ success: true, deleted: 2 });
    expect(logAction).toHaveBeenCalledWith(
      9,
      'ADMIN_BULK_DELETE_AUDIT_LOGS',
      'audit_log',
      0,
      { ids: [1, 2, 3], deleted: 2 },
      null,
    );
  });
});

describe('[A3] BulkDeleteAuditLogsDto', () => {
  it('mảng hợp lệ -> không lỗi', async () => {
    expect(await errorsOf(BulkDeleteAuditLogsDto, { ids: [1, 2, 3] })).toEqual(
      [],
    );
  });
  it('mảng rỗng -> lỗi', async () => {
    expect(await errorsOf(BulkDeleteAuditLogsDto, { ids: [] })).toEqual([
      'ids',
    ]);
  });
  it(`quá ${AUDIT_BULK_DELETE_MAX_IDS} ID -> lỗi (chặn câu IN (...) khổng lồ)`, async () => {
    const ids = Array.from(
      { length: AUDIT_BULK_DELETE_MAX_IDS + 1 },
      (_, i) => i + 1,
    );
    expect(await errorsOf(BulkDeleteAuditLogsDto, { ids })).toEqual(['ids']);
  });
  it('ID số thực / âm / 0 -> lỗi', async () => {
    expect(await errorsOf(BulkDeleteAuditLogsDto, { ids: [1.5] })).toEqual([
      'ids',
    ]);
    expect(await errorsOf(BulkDeleteAuditLogsDto, { ids: [-1] })).toEqual([
      'ids',
    ]);
    expect(await errorsOf(BulkDeleteAuditLogsDto, { ids: [0] })).toEqual([
      'ids',
    ]);
  });
});

describe('[A3] UpdateAuditSettingsDto.retentionDays khớp RetentionService.parseDays (7..3650, số nguyên)', () => {
  it('7, 90, 3650 hợp lệ', async () => {
    for (const d of [7, 90, 3650])
      expect(
        await errorsOf(UpdateAuditSettingsDto, {
          enabled: true,
          retentionDays: d,
        }),
      ).toEqual([]);
  });
  it('0, 3, 1.5, 3651 bị từ chối (trước đây được lưu nhưng job dọn âm thầm dùng 90 ngày)', async () => {
    for (const d of [0, 3, 1.5, 3651]) {
      expect(
        await errorsOf(UpdateAuditSettingsDto, {
          enabled: true,
          retentionDays: d,
        }),
      ).toEqual(['retentionDays']);
    }
  });
});
