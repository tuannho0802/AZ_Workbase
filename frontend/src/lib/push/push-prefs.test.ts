import { describe, expect, it } from 'vitest';
import type { PushModule, PushSettings } from '@/lib/api/push.api';
import { previewNotification, sameClock, describeQuiet, diffSettings, isKeyOn, isModuleOn, moduleCount, setGroup, setKey, setModule, timezoneOptions } from './push-prefs';

const TASK: PushModule = {
  key: 'task',
  label: 'Công việc',
  groups: [
    { label: 'A', keys: [{ key: 'task.locked', label: 'Khoá' }] },
    { label: 'Checklist', keys: [{ key: 'task.checklist.added', label: '+' }, { key: 'task.checklist.checked', label: 'tick' }] },
  ],
};

describe('push-prefs', () => {
  it('module / khoá', () => {
    expect(isModuleOn([], 'task')).toBe(true);
    expect(isModuleOn(['module:task'], 'task')).toBe(false);
    expect(isKeyOn(['task.locked'], 'task.locked')).toBe(false);
    expect(moduleCount(['task.locked'], TASK)).toEqual({ on: 2, total: 3 });
    expect(moduleCount(['module:task'], TASK)).toEqual({ on: 0, total: 3 });
  });

  it('setModule: tắt giữ lựa chọn bên trong; bật mà mọi khoá đang tắt -> bật lại hết', () => {
    expect(setModule(['task.locked'], TASK, false)).toEqual(['task.locked', 'module:task']);
    expect(setModule(['task.locked', 'module:task'], TASK, true)).toEqual(['task.locked']);
    const allOff = ['task.locked', 'task.checklist.added', 'task.checklist.checked', 'module:task'];
    expect(setModule(allOff, TASK, true)).toEqual([]);
  });

  it('setKey / setGroup không trùng', () => {
    expect(setKey(['a'], 'a', false)).toEqual(['a']);
    expect(setKey(['a'], 'a', true)).toEqual([]);
    expect(setGroup(['task.checklist.added'], ['task.checklist.added', 'task.checklist.checked'], false)).toEqual(['task.checklist.added', 'task.checklist.checked']);
    expect(setGroup(['task.checklist.added', 'x'], ['task.checklist.added', 'task.checklist.checked'], true)).toEqual(['x']);
  });

  it('diffSettings: chỉ trường khác; mảng so không theo thứ tự', () => {
    const saved = { disabledKeys: ['a', 'b'], quietEnabled: false, quietDays: [1, 2], catchupMode: 'summary' } as unknown as PushSettings;
    expect(diffSettings(saved, { disabledKeys: ['b', 'a'], quietEnabled: false, quietDays: [2, 1] })).toEqual({});
    expect(diffSettings(saved, { quietEnabled: true, catchupMode: 'each', quietDays: [1] })).toEqual({ quietEnabled: true, catchupMode: 'each', quietDays: [1] });
  });

  it('describeQuiet', () => {
    expect(describeQuiet({ quietStart: '22:00', quietEnd: '07:00', quietDays: [] })).toBe('22:00 → 07:00 hôm sau, mọi ngày');
    expect(describeQuiet({ quietStart: '12:00', quietEnd: '13:30', quietDays: [1, 2, 3, 4, 5] })).toBe('12:00 → 13:30, T2 - T6');
    expect(describeQuiet({ quietStart: '22:00', quietEnd: '07:00', quietDays: [0, 6] })).toBe('22:00 → 07:00 hôm sau, T7, CN');
  });

  it('timezoneOptions thêm múi giờ lạ', () => {
    const opts = timezoneOptions('Asia/Ho_Chi_Minh', 'Europe/Berlin');
    expect(opts[0].value).toBe('Asia/Ho_Chi_Minh');
    expect(opts.filter((o) => o.value === 'Asia/Ho_Chi_Minh')).toHaveLength(1);
    expect(opts.some((o) => o.value === 'Europe/Berlin')).toBe(true);
  });

  it('sameClock: Asia/Saigon ≡ Asia/Ho_Chi_Minh; Tokyo khác; tên sai -> khác', () => {
    expect(sameClock('Asia/Saigon', 'Asia/Ho_Chi_Minh')).toBe(true);
    expect(sameClock('Asia/Tokyo', 'Asia/Ho_Chi_Minh')).toBe(false);
    expect(sameClock('Mars/X', 'Asia/Ho_Chi_Minh')).toBe(false);
  });

  it('previewNotification khớp định dạng BE (Chi tiết có Module + câu; Tóm gọn không lộ tên)', () => {
    expect(previewNotification('detailed').title).toBe('AZWorkbase · Công việc');
    const c = previewNotification('compact');
    expect(c).toEqual({ title: 'AZWorkbase', body: 'Công việc: bạn có 1 thông báo mới' });
  });
});
