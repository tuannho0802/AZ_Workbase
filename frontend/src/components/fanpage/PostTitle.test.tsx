import { describe, expect, it } from 'vitest';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { PostTitle, splitHashtags, truncateTitle } from './PostTitle';

const SAMPLE =
    'Muốn theo sát thị trường vàng? Nhóm Zalo miễn phí cập nhật giá vàng mỗi ngày, tin tức Fed, giải đáp thắc mắc và cảnh báo những chiêu trò lừa đảo. #giavanghomnay #vang9999 #tinvang #Fed';

describe('splitHashtags', () => {
    it('bắt đúng hashtag (kể cả tiếng Việt có dấu, số, _), không bắt "#" giữa link', () => {
        const tags = splitHashtags(SAMPLE).filter((p) => p.hashtag).map((p) => p.text);
        expect(tags).toEqual(['#giavanghomnay', '#vang9999', '#tinvang', '#Fed']);
        expect(splitHashtags('Giá #vàng_9999 hôm nay').filter((p) => p.hashtag).map((p) => p.text)).toEqual(['#vàng_9999']);
        expect(splitHashtags('xem https://x.com/trang#muc nhé').some((p) => p.hashtag)).toBe(false);
        expect(splitHashtags('(#SJC), #Fed.').filter((p) => p.hashtag).map((p) => p.text)).toEqual(['#SJC', '#Fed']);
        // Ghép lại đúng nguyên văn.
        expect(splitHashtags(SAMPLE).map((p) => p.text).join('')).toBe(SAMPLE);
    });
});

describe('truncateTitle', () => {
    it('ngắn hơn giới hạn -> giữ nguyên; dài -> cắt ở khoảng trắng gần nhất + "…", không quá 51 ký tự', () => {
        expect(truncateTitle('SJC giảm giá bán')).toEqual({ text: 'SJC giảm giá bán', truncated: false });
        const r = truncateTitle(SAMPLE);
        expect(r.truncated).toBe(true);
        expect(r.text).toBe('Muốn theo sát thị trường vàng? Nhóm Zalo miễn phí…');
        expect(Array.from(r.text).length).toBeLessThanOrEqual(51);
        // Không cắt đôi 1 từ.
        expect(truncateTitle('a'.repeat(80)).text).toBe(`${'a'.repeat(50)}…`);
    });
});

describe('PostTitle', () => {
    it('ô hiện bản rút gọn, rê chuột hiện đầy đủ + hashtag được tô màu trong tooltip', async () => {
        const { container } = render(<PostTitle text={SAMPLE} href="https://www.facebook.com/reel/1/" />);
        expect(screen.getByRole('link')).toHaveTextContent('Muốn theo sát thị trường vàng? Nhóm Zalo miễn phí…');
        fireEvent.mouseEnter(screen.getByRole('link'));
        await waitFor(() => expect(document.body.textContent).toContain('#giavanghomnay #vang9999 #tinvang #Fed'));
        expect([...document.querySelectorAll('[data-hashtag]')].map((e) => e.textContent)).toEqual(['#giavanghomnay', '#vang9999', '#tinvang', '#Fed']);
        expect(container).toBeTruthy();
    });
    it('tiêu đề ngắn có hashtag -> tô màu ngay trong ô, không cần tooltip; trống -> dùng chữ dự phòng', () => {
        const { container, rerender } = render(<PostTitle text="Giá vàng #SJC" strong />);
        expect(container.querySelector('[data-hashtag]')?.textContent).toBe('#SJC');
        rerender(<PostTitle text={null} href="https://x" fallback="Mở bài đăng" />);
        expect(screen.getByRole('link')).toHaveTextContent('Mở bài đăng');
    });
});
