import {
  buildPushPayload,
  moduleLabel,
  pushTopic,
  pushUrlFor,
} from './push-payload';

const base = {
  userId: 1,
  eventType: 'task.status_changed',
  category: 'task',
  entityType: 'periodic_task',
  entityId: 7,
  title: 'An đổi trạng thái "Báo cáo"',
};

describe('push payload', () => {
  it('url khớp resolve-link FE', () => {
    expect(pushUrlFor(base)).toBe('/cong-viec-dinh-ky?focus=7');
    expect(
      pushUrlFor({ ...base, entityType: 'customer', category: 'customer' }),
    ).toBe('/customers?id=7');
    expect(pushUrlFor({ ...base, entityType: 'fanpage' })).toBe(
      '/fanpage?id=7',
    );
    expect(pushUrlFor({ ...base, eventType: 'task.deleted' })).toBe(
      '/thong-bao',
    );
    expect(
      pushUrlFor({
        ...base,
        category: 'manual',
        entityType: null,
        entityId: null,
      }),
    ).toBe('/thong-bao');
    expect(pushUrlFor({ ...base, entityId: null })).toBe('/thong-bao');
  });

  it('moduleLabel', () => {
    expect(moduleLabel(base)).toBe('Công việc');
    expect(moduleLabel({ category: 'customer', entityType: 'customer' })).toBe(
      'Khách hàng',
    );
    expect(moduleLabel({ category: 'task', entityType: 'fanpage' })).toBe(
      'Fanpage',
    );
    expect(moduleLabel({ category: 'manual', entityType: null })).toBe(
      'Thông báo từ quản lý',
    );
  });

  it('chi tiết: tiêu đề có Module, nội dung = câu thông báo (+ body)', () => {
    const p = buildPushPayload({ ...base, body: 'Hạn: mai' });
    expect(p.title).toBe('AZWorkbase · Công việc');
    expect(p.body).toBe('An đổi trạng thái "Báo cáo"\nHạn: mai');
    expect(p.tag).toBe('task.status_changed:periodic_task:7');
  });

  it('tóm gọn: không lộ nội dung', () => {
    const p = buildPushPayload(base, 'compact');
    expect(p.body).not.toContain('Báo cáo');
    expect(p.body).toContain('Công việc');
    expect(p.url).toBe('/cong-viec-dinh-ky?focus=7');
  });

  it('cắt nội dung quá dài', () => {
    expect(
      buildPushPayload({ ...base, title: 'x'.repeat(1000) }).body.length,
    ).toBe(400);
  });

  it('topic ≤ 32 ký tự, ổn định', () => {
    expect(pushTopic('a')).toHaveLength(32);
    expect(pushTopic('a')).toBe(pushTopic('a'));
  });
});
