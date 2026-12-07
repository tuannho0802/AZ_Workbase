import {
  AUTO_TITLE_MAX,
  EVENT_CATALOG,
  NOTIFICATION_EVENT_TYPES,
  NotificationEventType,
  PARAMS_ENTITY_IDS_MAX,
  RecipientRelation,
  renderNotification,
  sanitizeParams,
  truncate,
} from './event-catalog';

describe('event-catalog', () => {
  const PII = /(\b0\d{9}\b|@[a-z0-9-]+\.[a-z]{2,}|\$\s?\d|\d+\s?USD)/i;

  it('mọi event có template default và khai đủ relation', () => {
    for (const type of NOTIFICATION_EVENT_TYPES) {
      const def = EVENT_CATALOG[type];
      expect(typeof def.templates.default).toBe('function');
      expect(def.relations.length).toBeGreaterThan(0);
    }
  });

  it('event bắt buộc đúng theo PLAN 4.3/4.4/4.5', () => {
    const mandatory = NOTIFICATION_EVENT_TYPES.filter(
      (t) => EVENT_CATALOG[t].mandatory,
    ).sort();
    expect(mandatory).toEqual(
      [
        'customer.created',
        'customer.assigned',
        'customer.assignment_changed',
        'customer.assignment_reclaimed',
        'customer.owner_changed',
        'task.created',
        'task.primary_changed',
        'task.secondary_added',
        'task.secondary_removed',
        'manual.broadcast',
      ].sort(),
    );
  });

  it('event gộp (coalesce) đúng theo PLAN; manual không gộp và không emit được', () => {
    const coalesced = NOTIFICATION_EVENT_TYPES.filter(
      (t) => EVENT_CATALOG[t].coalesce,
    ).sort();
    expect(coalesced).toEqual(
      [
        'customer.updated',
        'customer.note_created',
        'task.updated',
        'task.customer_linked',
        'task.customer_unlinked',
        'task.checklist_changed',
        'task.feedback_updated',
      ].sort(),
    );
    expect(EVENT_CATALOG['manual.broadcast'].emittable).toBe(false);
    expect(EVENT_CATALOG['manual.broadcast'].coalesce).toBe(false);
  });

  it('template: KHÔNG rò PII kể cả khi params chứa SĐT/email/số tiền (snapshot mọi event × relation)', () => {
    const params = sanitizeParams({
      phone: '0901234567',
      email: 'a@b.com',
      amount: 5000,
      toStatus: 'Hoàn thành',
    })!;
    for (const type of NOTIFICATION_EVENT_TYPES) {
      const def = EVENT_CATALOG[type];
      for (const relation of def.relations) {
        const out = renderNotification(def, relation, {
          actorName: 'Trần B',
          entityName: 'Khách A',
          count: 3,
          params,
        });
        expect(out.title).not.toMatch(PII);
        expect(out.body ?? '').not.toMatch(PII);
      }
    }
  });

  it('biến thể theo relation của customer.created', () => {
    const def = EVENT_CATALOG['customer.created'];
    const input = { actorName: 'Lan', entityName: 'Nam', count: 1, params: {} };
    expect(
      renderNotification(def, RecipientRelation.CUSTOMER_PRIMARY_SALES, input)
        .title,
    ).toBe('Lan vừa tạo khách hàng Nam và giao cho bạn phụ trách.');
    expect(
      renderNotification(def, RecipientRelation.CUSTOMER_MARKETING_OWNER, input)
        .title,
    ).toBe('Lan vừa tạo khách hàng Nam (Marketing phụ trách: bạn).');
  });

  it('customer.assigned: batch (N>1) và phân biệt Sales chính / được chia', () => {
    const def = EVENT_CATALOG['customer.assigned'];
    const base = {
      actorName: 'Lan',
      entityName: 'Nam',
      params: {} as Record<string, unknown>,
    };
    expect(
      renderNotification(def, RecipientRelation.ASSIGNEE_NEW, {
        ...base,
        count: 5,
      }).title,
    ).toContain('5 khách hàng');
    expect(
      renderNotification(def, RecipientRelation.ASSIGNEE_NEW, {
        ...base,
        count: 1,
        params: { isPrimary: true },
      }).title,
    ).toContain('Sales phụ trách chính');
    expect(
      renderNotification(def, RecipientRelation.ASSIGNEE_NEW, {
        ...base,
        count: 1,
      }).title,
    ).toContain('Sales được chia');
  });

  it('title bị cắt ≤ 200 ký tự', () => {
    const out = renderNotification(
      EVENT_CATALOG['customer.updated'],
      RecipientRelation.CUSTOMER_PRIMARY_SALES,
      {
        actorName: 'A',
        entityName: 'x'.repeat(1000),
        count: 1,
        params: {},
      },
    );
    expect(out.title.length).toBeLessThanOrEqual(AUTO_TITLE_MAX);
    expect(out.title.endsWith('…')).toBe(true);
  });

  describe('sanitizeParams (chốt chặn PII)', () => {
    it('vứt key ngoài allowlist', () => {
      expect(
        sanitizeParams({
          phone: '0901',
          email: 'a@b.c',
          amount: 1,
          note: 'x',
          count: 2,
        }),
      ).toEqual({ count: 2 });
    });
    it('undefined / toàn key lạ → null', () => {
      expect(sanitizeParams(undefined)).toBeNull();
      expect(sanitizeParams({ phone: '0901' })).toBeNull();
    });
    it('entityIds: chỉ số nguyên, cắt còn 50', () => {
      const ids = Array.from({ length: 80 }, (_, i) => i + 1);
      const out = sanitizeParams({ entityIds: [...ids, 'x', 1.5] })!;
      expect((out.entityIds as number[]).length).toBe(PARAMS_ENTITY_IDS_MAX);
    });
    it('changedFields: chỉ field trong allowlist customer', () => {
      expect(
        sanitizeParams({
          changedFields: ['status', 'phone', 'email', 'closedDate'],
        }),
      ).toEqual({
        changedFields: ['status', 'closedDate'],
      });
    });
    it('chuỗi dài bị cắt 100; object lồng bị bỏ', () => {
      const out = sanitizeParams({
        toStatus: 'y'.repeat(500),
        senderName: { x: 1 } as unknown as string,
      })!;
      expect((out.toStatus as string).length).toBe(100);
      expect(out.senderName).toBeUndefined();
    });
  });

  it('truncate', () => {
    expect(truncate('abc', 5)).toBe('abc');
    expect(truncate('abcdef', 5)).toBe('abcd…');
  });
});

describe('event-catalog - Fanpage (GĐ3)', () => {
  it('2 event nhắc việc: emit được, không bắt buộc, không gộp, gửi cho người phụ trách Page', () => {
    for (const type of ['fanpage.silent', 'fanpage.weekly_at_risk'] as const) {
      const def = EVENT_CATALOG[type];
      expect(def.entityType).toBe('fanpage');
      expect(def.emittable).toBe(true);
      expect(def.mandatory).toBe(false);
      expect(def.coalesce).toBe(false);
      expect(def.defaultEnabled).toBe(true);
      expect(def.relations).toEqual([RecipientRelation.FANPAGE_OWNER]);
    }
  });

  it('fanpage.silent: có tên Page + số ngày; thiếu số ngày vẫn hợp lệ', () => {
    const def = EVENT_CATALOG['fanpage.silent'];
    const base = { actorName: 'Hệ thống', entityName: 'Tin Gold', count: 1 };
    const a = renderNotification(def, RecipientRelation.FANPAGE_OWNER, { ...base, params: { days: 5 } });
    expect(a.title).toContain('Tin Gold');
    expect(a.title).toContain('5 ngày');
    const b = renderNotification(def, RecipientRelation.FANPAGE_OWNER, { ...base, params: {} });
    expect(b.title).toContain('Tin Gold');
    expect(b.title).not.toContain('undefined');
  });

  it('fanpage.weekly_at_risk: hiện tiến độ x/y khi đủ số; thiếu mục tiêu vẫn hợp lệ', () => {
    const def = EVENT_CATALOG['fanpage.weekly_at_risk'];
    const base = { actorName: 'Hệ thống', entityName: 'Review Sàn A', count: 1 };
    expect(renderNotification(def, RecipientRelation.FANPAGE_OWNER, { ...base, params: { weekCount: 2, target: 5 } }).title).toContain('2/5');
    const none = renderNotification(def, RecipientRelation.FANPAGE_OWNER, { ...base, params: { weekCount: 2 } }).title;
    expect(none).not.toContain('undefined');
    expect(none).not.toContain('NaN');
  });

  it('sanitizeParams giữ days/weekCount/target và vẫn vứt key lạ (PII)', () => {
    expect(sanitizeParams({ days: 7, weekCount: 2, target: 5, phone: '0901234567' })).toEqual({ days: 7, weekCount: 2, target: 5 });
  });

  it('Người giám sát Task: có ở MỌI sự kiện Task (đứng cuối, kể cả nhắc hạn / quá hạn); câu chữ "[Giám sát]", không xưng "bạn"', () => {
    const input = { actorName: 'Lan', entityName: 'TASK A', count: 1, params: { toStatus: 'Đang làm' } };
    for (const type of NOTIFICATION_EVENT_TYPES.filter((t) => t.startsWith('task.'))) {
      const def = EVENT_CATALOG[type];
      expect(def.relations[def.relations.length - 1]).toBe(RecipientRelation.TASK_SUPERVISOR);
      const title = renderNotification(def, RecipientRelation.TASK_SUPERVISOR, input).title;
      expect(title.startsWith('[Giám sát] Lan')).toBe(true);
      expect(title).not.toMatch(/\bbạn\b/);
    }
    expect(renderNotification(EVENT_CATALOG['task.status_changed'], RecipientRelation.TASK_SUPERVISOR, input).title).toBe(
      '[Giám sát] Lan chuyển công việc TASK A sang "Đang làm".',
    );
    // Đổi phòng ban: CHỈ người giám sát nhận (người phụ trách cố ý không được báo).
    expect(EVENT_CATALOG['task.department_changed'].relations).toEqual([RecipientRelation.TASK_SUPERVISOR]);
  });

  it('gộp "N công việc" (đợt tự động): quá hạn / tự khoá - người phụ trách và người giám sát', () => {
    const batch = { actorName: 'Hệ thống', entityName: '', count: 3, params: { auto: true } };
    expect(renderNotification(EVENT_CATALOG['task.overdue'], RecipientRelation.TASK_PRIMARY_ASSIGNEE, batch).title).toBe(
      'Hệ thống đánh dấu 3 công việc của bạn là quá hạn - hãy hoàn thành sớm nhé.',
    );
    expect(renderNotification(EVENT_CATALOG['task.overdue'], RecipientRelation.TASK_SUPERVISOR, batch).title).toBe(
      '[Giám sát] Hệ thống đánh dấu 3 công việc là quá hạn.',
    );
    expect(renderNotification(EVENT_CATALOG['task.locked'], RecipientRelation.TASK_PRIMARY_ASSIGNEE, batch).title).toBe(
      'Hệ thống đã khoá 3 công việc quá hạn của bạn.',
    );
    const one = { actorName: 'Lan', entityName: 'TASK A', count: 1, params: {} };
    expect(renderNotification(EVENT_CATALOG['task.overdue'], RecipientRelation.TASK_PRIMARY_ASSIGNEE, one).title).toBe(
      'Lan đánh dấu công việc TASK A là quá hạn - hãy hoàn thành sớm nhé.',
    );
  });

  it('đổi phòng ban / liên kết Task cha / đổi trạng thái khách hàng loạt: câu chữ đủ thông tin, thiếu tên vẫn hợp lệ', () => {
    const r = (type: NotificationEventType, relation: RecipientRelation, params: Record<string, unknown>, count = 1, entityName = 'X') =>
      renderNotification(EVENT_CATALOG[type], relation, { actorName: 'Lan', entityName, count, params }).title;
    const SUP = RecipientRelation.TASK_SUPERVISOR;
    expect(r('task.department_changed', SUP, { fromDepartment: 'Media', toDepartment: 'Kinh doanh' })).toBe(
      '[Giám sát] Lan chuyển công việc X từ phòng "Media" sang phòng "Kinh doanh".',
    );
    expect(r('task.department_changed', SUP, {})).toBe('[Giám sát] Lan chuyển công việc X sang phòng ban khác.');
    expect(r('task.parent_linked', RecipientRelation.TASK_PRIMARY_ASSIGNEE, { parentName: 'Kế hoạch tháng' })).toBe(
      'Lan vừa liên kết công việc X vào công việc cha "Kế hoạch tháng".',
    );
    expect(r('task.parent_linked', RecipientRelation.TASK_PRIMARY_ASSIGNEE, {})).toBe('Lan vừa liên kết công việc X vào 1 công việc cha.');
    expect(r('customer.bulk_status_changed', RecipientRelation.CUSTOMER_PRIMARY_SALES, { toStatus: 'Đã chốt' }, 12, '')).toBe(
      'Lan đổi trạng thái 12 khách hàng bạn phụ trách sang "Đã chốt".',
    );
    expect(r('customer.bulk_status_changed', RecipientRelation.CUSTOMER_PRIMARY_SALES, {}, 1, 'Anh B')).toBe(
      'Lan đổi trạng thái khách hàng Anh B.',
    );
  });

  it('task.deadline_passed: kèm ngày hạn; thiếu ngày vẫn hợp lệ; người giám sát không bị xưng "bạn"', () => {
    const def = EVENT_CATALOG['task.deadline_passed'];
    const i = { actorName: 'Hệ thống', entityName: 'TASK A', count: 1, params: { deadline: '04/12/2026' } };
    expect(renderNotification(def, RecipientRelation.TASK_PRIMARY_ASSIGNEE, i).title).toBe(
      'Hệ thống báo: công việc TASK A đã hết hạn (hạn 04/12/2026) mà chưa hoàn thành - hãy hoàn thành sớm nhé.',
    );
    expect(renderNotification(def, RecipientRelation.TASK_SUPERVISOR, i).title).toBe(
      '[Giám sát] Hệ thống báo: công việc TASK A đã hết hạn (hạn 04/12/2026) mà chưa hoàn thành.',
    );
    expect(renderNotification(def, RecipientRelation.TASK_PRIMARY_ASSIGNEE, { ...i, params: {} }).title).not.toContain('(hạn');
    expect(sanitizeParams({ deadline: '04/12/2026' })).toEqual({ deadline: '04/12/2026' });
  });
});
