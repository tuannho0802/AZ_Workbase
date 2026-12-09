import { describe, expect, it } from 'vitest';
import { isPostItem, postsSuffix } from './kpi-format';

describe('kpi-format: bài viết (post)', () => {
  it('isPostItem: chỉ kind = post; backend cũ (không có kind) là clip', () => {
    expect(isPostItem({ kind: 'post' })).toBe(true);
    expect(isPostItem({ kind: 'clip' })).toBe(false);
    expect(isPostItem({})).toBe(false);
    expect(isPostItem({ kind: null })).toBe(false);
  });

  it('postsSuffix: ẩn khi 0 / không có, hiện "+N bài viết" khi có', () => {
    expect(postsSuffix(undefined)).toBe('');
    expect(postsSuffix(null)).toBe('');
    expect(postsSuffix(0)).toBe('');
    expect(postsSuffix(3)).toBe('+3 bài viết');
  });
});
