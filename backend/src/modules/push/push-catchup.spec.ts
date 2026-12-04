import { buildCatchupPayloads, CATCHUP_EACH_MAX, moduleBreakdown } from './push-catchup';

const n = (i: number, entityType = 'periodic_task', category = 'task') => ({
  userId: 1,
  eventType: 'task.updated',
  category,
  entityType,
  entityId: i,
  title: `Thông báo ${i}`,
});

describe('push-catchup', () => {
  it('moduleBreakdown: nhiều nhất đứng trước', () => {
    expect(moduleBreakdown([n(1), n(2), n(3, 'customer', 'customer')])).toBe('Công việc 2 · Khách hàng 1');
  });

  it('off / rỗng -> không gửi', () => {
    expect(buildCatchupPayloads(1, [n(1)], 'off')).toEqual([]);
    expect(buildCatchupPayloads(1, [], 'summary')).toEqual([]);
  });

  it('summary: 1 thông báo tổng hợp mở hộp thư', () => {
    const [p, ...rest] = buildCatchupPayloads(1, [n(1), n(2, 'customer', 'customer')], 'summary');
    expect(rest).toEqual([]);
    expect(p.body).toBe('Trong giờ yên lặng bạn có 2 thông báo mới: Công việc 1 · Khách hàng 1');
    expect(p.url).toBe('/thong-bao');
    expect(p.tag).toBe('catchup:1');
  });

  it('summary + tóm gọn: không liệt kê Module', () => {
    expect(buildCatchupPayloads(1, [n(1)], 'summary', 'compact')[0].body).toBe('Trong giờ yên lặng bạn có 1 thông báo mới.');
    expect(buildCatchupPayloads(1, [n(1), n(2)], 'each', 'compact')).toHaveLength(1);
  });

  it(`each: tối đa ${CATCHUP_EACH_MAX} cái, cũ -> mới, phần dư gom 1 dòng`, () => {
    const items = Array.from({ length: 13 }, (_, i) => n(13 - i)); // mới nhất trước
    const out = buildCatchupPayloads(1, items, 'each');
    expect(out).toHaveLength(CATCHUP_EACH_MAX + 1);
    expect(out[0].body).toBe('Và 3 thông báo khác trong giờ yên lặng: Công việc 3');
    expect(out[1].body).toBe('Thông báo 4');
    expect(out[out.length - 1].body).toBe('Thông báo 13');
  });
});
