import { planChecklistTickRelabel } from './relabel-checklist-tick-logs';

describe('Đổi log tick checklist cũ sang đúng hành động', () => {
  it('chỉ tick (nội dung bị ghi thiếu do lỗi cũ) -> "Tick checklist", giữ nội dung cũ', () => {
    expect(
      planChecklistTickRelabel([{ id: 1, oldData: { itemId: 9, content: 'EDIT VIDEO', isDone: false }, newData: { itemId: 9, isDone: true } }]),
    ).toEqual([{ id: 1, action: 'checklist_item_checked', newData: { itemId: 9, content: 'EDIT VIDEO', isDone: true } }]);
  });
  it('bỏ tick, nội dung giữ nguyên; JSON dạng chuỗi (MariaDB) đọc được', () => {
    const r = planChecklistTickRelabel([
      { id: 2, oldData: JSON.stringify({ itemId: 3, content: 'A', isDone: true }), newData: JSON.stringify({ itemId: 3, content: 'A', isDone: false }) },
    ]);
    expect(r).toEqual([{ id: 2, action: 'checklist_item_unchecked', newData: { itemId: 3, content: 'A', isDone: false } }]);
  });
  it('sửa nội dung thật / vừa sửa vừa tick / dữ liệu hỏng -> giữ nguyên', () => {
    expect(
      planChecklistTickRelabel([
        { id: 3, oldData: { content: 'A', isDone: false }, newData: { content: 'B', isDone: false } },
        { id: 4, oldData: { content: 'A', isDone: false }, newData: { content: 'B', isDone: true } },
        { id: 5, oldData: '{hỏng', newData: {} },
      ]),
    ).toEqual([]);
  });
});
