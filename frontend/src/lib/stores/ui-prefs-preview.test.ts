import { beforeEach, describe, expect, it } from 'vitest';
import { renderHook, act } from '@testing-library/react';
import { useEffectivePref, useUiPrefsStore } from './ui-prefs.store';

describe('Bản nháp xem trước ở trang Cài đặt (không gửi request tới khi bấm Lưu)', () => {
  beforeEach(() => {
    localStorage.clear();
    useUiPrefsStore.getState().reset();
  });

  it('setPreview đổi giá trị hiệu lực nhưng KHÔNG đổi giá trị đã lưu; clearPreview về như cũ', () => {
    const { result } = renderHook(() => [useEffectivePref('primaryColor'), useEffectivePref('fontSize')] as const);
    act(() => useUiPrefsStore.getState().setPreview({ primaryColor: '#722ed1', fontSize: 18 }));
    expect(result.current).toEqual(['#722ed1', 18]);
    expect(useUiPrefsStore.getState().primaryColor).toBeNull();
    act(() => useUiPrefsStore.getState().clearPreview());
    expect(result.current).toEqual([null, null]);
  });

  it('chọn lại đúng giá trị đã lưu -> không còn tính là thay đổi', () => {
    const st = useUiPrefsStore.getState();
    act(() => st.setPreview({ themeMode: 'dark', density: 'compact' }));
    act(() => useUiPrefsStore.getState().setPreview({ themeMode: 'light' }));
    expect(useUiPrefsStore.getState().preview).toEqual({ density: 'compact' });
    act(() => useUiPrefsStore.getState().setPreview({ density: 'comfortable' }));
    expect(useUiPrefsStore.getState().preview).toBeNull();
  });

  it('bản nháp KHÔNG lưu localStorage (F5 = bỏ nháp); đăng xuất cũng xoá nháp', () => {
    act(() => useUiPrefsStore.getState().setPreview({ sidebarTheme: 'light' }));
    expect(localStorage.getItem('az-ui-prefs') ?? '').not.toContain('preview');
    act(() => useUiPrefsStore.getState().reset());
    expect(useUiPrefsStore.getState().preview).toBeNull();
  });
});
