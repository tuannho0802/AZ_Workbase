import { describe, expect, it } from 'vitest';
import { diffSecondaryAssignees } from './secondary-assignee-diff';

describe('diffSecondaryAssignees - "chính khác phụ" khi Lưu modal Công việc', () => {
    it('tạo mới: chọn X làm chính trong khi X còn ở danh sách phụ -> KHÔNG gọi thêm phụ X (trước đây BE trả 400)', () => {
        const r = diffSecondaryAssignees({
            original: [],
            selected: [7, 8],
            primaryId: 7,
        });
        expect(r.final).toEqual([8]);
        expect(r.toAdd).toEqual([8]);
        expect(r.toRemove).toEqual([]);
    });

    it('sửa: đổi chính sang người đang là phụ -> không thêm, không gỡ người đó (BE tự gỡ khi đổi chính)', () => {
        const r = diffSecondaryAssignees({
            original: [7, 8],
            selected: [7, 8],
            primaryId: 7,
        });
        expect(r.toAdd).toEqual([]);
        expect(r.toRemove).toEqual([]);
        expect(r.final).toEqual([8]);
    });

    it('gộp người đang chọn dở (chưa bấm Gán), bỏ trùng; gỡ người bị bỏ khỏi danh sách', () => {
        const r = diffSecondaryAssignees({
            original: [1, 2],
            selected: [2, 3],
            pending: [3, 4],
            primaryId: 9,
        });
        expect(r.final).toEqual([2, 3, 4]);
        expect(r.toAdd).toEqual([3, 4]);
        expect(r.toRemove).toEqual([1]);
    });
});
