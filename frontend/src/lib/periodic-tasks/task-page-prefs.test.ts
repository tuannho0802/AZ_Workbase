import { beforeEach, describe, expect, it } from 'vitest';
import { DEFAULT_TASK_PAGE_PREFS, parseTaskPagePrefs, readTaskPagePrefs, taskPagePrefsKey, writeTaskPagePrefs } from './task-page-prefs';

describe('Nhớ cách xem trang Công việc định kỳ (localStorage)', () => {
  beforeEach(() => localStorage.clear());

  it('chưa lưu -> mặc định như trước (Tuần này, Của tôi, Xem theo Ngày)', () => {
    expect(readTaskPagePrefs(1)).toEqual(DEFAULT_TASK_PAGE_PREFS);
    expect(readTaskPagePrefs(undefined)).toEqual(DEFAULT_TASK_PAGE_PREFS);
  });

  it('lưu rồi đọc lại đúng, riêng từng tài khoản', () => {
    const p = { ...DEFAULT_TASK_PAGE_PREFS, mine: false, statusId: 3, departmentId: 2, overdueOnly: true, quickRange: 'thisMonth' as const, view: 'kanban' as const, iconActions: false, limit: 50 };
    writeTaskPagePrefs(7, p);
    expect(readTaskPagePrefs(7)).toEqual(p);
    expect(readTaskPagePrefs(8)).toEqual(DEFAULT_TASK_PAGE_PREFS);
  });

  it('khoảng tự chọn (quickRange null) được giữ là null; giá trị lạ / dữ liệu hỏng -> mặc định từng trường', () => {
    expect(parseTaskPagePrefs({ quickRange: null }).quickRange).toBeNull();
    const r = parseTaskPagePrefs({ view: 'trash', periodType: 'hourly', statusId: -1, limit: 33, quickRange: 'xx', mine: 'yes' });
    expect(r).toEqual(DEFAULT_TASK_PAGE_PREFS);
    localStorage.setItem(taskPagePrefsKey(1), '{hỏng');
    expect(readTaskPagePrefs(1)).toEqual(DEFAULT_TASK_PAGE_PREFS);
  });
});
