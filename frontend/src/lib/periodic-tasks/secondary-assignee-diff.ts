/**
 * Tính danh sách Phụ trách phụ cần THÊM / GỠ khi bấm "Lưu" ở modal Tạo/Sửa Công việc định kỳ.
 *
 * Quy tắc "chính khác phụ": người được chọn làm Phụ trách CHÍNH không bao giờ nằm trong danh sách phụ.
 *  - Trước đây ô "Người phụ trách chính" KHÔNG loại người đang ở danh sách phụ -> chọn X làm chính rồi Lưu:
 *    + Tạo mới: vẫn gọi "thêm phụ X" -> BE trả 400 -> toast lỗi dù Task đã tạo.
 *    + Sửa: X thành vừa chính vừa phụ (hiện 2 lần, bị đếm 2 lần ở Hiệu suất).
 *  - BE (`update()`) nay tự gỡ dòng phụ của người vừa thành chính, nên FE KHÔNG gọi gỡ người đó nữa (tránh 404 thừa).
 */
export function diffSecondaryAssignees(input: {
    /** Danh sách phụ lúc mở modal (rỗng khi tạo mới). */
    original: number[];
    /** Danh sách phụ đang hiển thị trong modal. */
    selected: number[];
    /** Người đang chọn dở trong ô tìm (chưa bấm "Gán") - coi như đã gán khi Lưu. */
    pending?: number[];
    /** Phụ trách chính sẽ được lưu. */
    primaryId?: number | null;
}): { final: number[]; toAdd: number[]; toRemove: number[] } {
    const { original, selected, pending = [], primaryId } = input;
    const final = Array.from(new Set([...selected, ...pending])).filter((id) => id !== primaryId);
    const toAdd = final.filter((id) => !original.includes(id));
    const toRemove = original.filter((id) => !final.includes(id) && id !== primaryId);
    return { final, toAdd, toRemove };
}
