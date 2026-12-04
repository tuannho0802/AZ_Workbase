import { beforeEach, describe, expect, it } from 'vitest';
import { act, render } from '@testing-library/react';
import { darkTagColors, Tag } from './ThemedTag';
import { useUiPrefsStore } from '@/lib/stores/ui-prefs.store';

const style = (el: Element | null) => (el as HTMLElement).style;

describe('Tag theo theme (màu hex ở chế độ Tối)', () => {
  beforeEach(() => useUiPrefsStore.getState().reset());

  it('màu preset / không màu -> không xử lý; màu hex -> nền trong suốt + chữ sáng đủ tương phản', () => {
    expect(darkTagColors('gold')).toBeNull();
    expect(darkTagColors(undefined)).toBeNull();
    const y = darkTagColors('#faad14')!;
    expect(y.background).toBe('rgba(250, 173, 20, 0.18)');
    // màu đậm (navy) -> chữ được pha sáng, không còn là navy
    const navy = darkTagColors('#061178')!;
    expect(navy.color).not.toBe('rgb(6, 17, 120)');
    expect(darkTagColors('rgb(24, 144, 255)')!.borderColor).toBe('rgba(24, 144, 255, 0.45)');
  });

  it('chế độ Sáng: y hệt antd (nền nhạt antd tự tính); chế độ Tối: nền tối pha sắc', () => {
    const { container, rerender } = render(<Tag color="#faad14">To-Do</Tag>);
    expect(style(container.querySelector('.ant-tag')).backgroundColor).toBe('rgb(254, 246, 230)');
    act(() => useUiPrefsStore.getState().patch({ themeMode: 'dark' }));
    rerender(<Tag color="#faad14">To-Do</Tag>);
    expect(style(container.querySelector('.ant-tag')).backgroundColor).toBe('rgba(250, 173, 20, 0.18)');
  });

  it('style người dùng truyền vẫn thắng; variant="solid" giữ nguyên antd; Tag.CheckableTag vẫn dùng được', () => {
    act(() => useUiPrefsStore.getState().patch({ themeMode: 'dark' }));
    const { container } = render(
      <>
        <Tag color="#1890ff" style={{ color: 'red' }}>a</Tag>
        <Tag color="#1890ff" variant="solid">b</Tag>
        <Tag.CheckableTag checked>c</Tag.CheckableTag>
      </>,
    );
    const tags = container.querySelectorAll('.ant-tag');
    expect(style(tags[0]).color).toBe('red');
    expect(style(tags[1]).backgroundColor).toBe('rgb(24, 144, 255)');
    expect(container.querySelector('.ant-tag-checkable')).toBeTruthy();
  });
});
