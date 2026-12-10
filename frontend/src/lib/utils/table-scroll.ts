import type { ColumnsType } from 'antd/es/table';

/**
 * Độ rộng cuộn ngang CỐ ĐỊNH cho bảng = tổng `width` các cột (kể cả cột nhóm `children`).
 *
 * Vì sao không dùng `scroll={{ x: 'max-content' }}`: bảng có cột `ellipsis` -> antd bật `table-layout: fixed`; khi đó
 * `max-content` lấy độ rộng TOÀN BỘ chữ dài nhất (tên, ghi chú, UTM...) làm chiều rộng bảng rồi CHIA phần dư vào mọi
 * cột -> 1 dòng dữ liệu dài là cả bảng phình (vd Khách hàng: 1.600px thành 2.600px, cột UTM 130px thành 520px) và
 * các cột lệch nhau theo dữ liệu. Dùng tổng `width` thì mỗi cột giữ đúng độ rộng đã thiết kế, chữ dài tự xuống dòng /
 * cắt "..." trong ô.
 *
 * Cột không khai `width` tính theo `fallback`. `extra` cộng thêm cho cột chọn dòng / nút mở rộng (antd tự thêm).
 */
export function scrollXOf<T>(columns: ColumnsType<T>, opts: { fallback?: number; extra?: number } = {}): number {
    const { fallback = 150, extra = 0 } = opts;
    const sum = (cols: ColumnsType<T>): number =>
        cols.reduce((acc, c) => {
            const children = (c as { children?: ColumnsType<T> }).children;
            if (children?.length) return acc + sum(children);
            const w = c.width;
            return acc + (typeof w === 'number' ? w : typeof w === 'string' && /^\d+(px)?$/.test(w) ? parseInt(w, 10) : fallback);
        }, 0);
    return sum(columns) + extra;
}
