import { describe, expect, it } from 'vitest';
import { scrollXOf } from './table-scroll';

describe('scrollXOf', () => {
    it('cộng width các cột, kể cả cột nhóm; cột thiếu width dùng fallback; cộng extra', () => {
        const cols = [
            { title: 'A', width: 100 },
            { title: 'B', width: '80px' },
            { title: 'Nhóm', children: [{ title: 'C', width: 60 }, { title: 'D' }] },
        ];
        expect(scrollXOf(cols)).toBe(100 + 80 + 60 + 150);
        expect(scrollXOf(cols, { fallback: 40, extra: 48 })).toBe(100 + 80 + 60 + 40 + 48);
    });
});
