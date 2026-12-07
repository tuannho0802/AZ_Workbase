import { groupCustomersByRecipient } from './bulk-status-recipients';

describe('groupCustomersByRecipient', () => {
  it('Sale chính + Marketing + Sale được chia; không trùng khách khi 1 người giữ nhiều vai trò', () => {
    const map = groupCustomersByRecipient(
      [
        { id: 2, salesUserId: 10, marketingUserId: 10 },
        { id: 1, salesUserId: 10, marketingUserId: 20 },
        { id: 3, salesUserId: null, marketingUserId: null },
      ],
      [
        { customerId: 1, assignedToId: 10 },
        { customerId: 3, assignedToId: 30 },
        { customerId: 99, assignedToId: 40 }, // khách không nằm trong đợt -> bỏ qua
      ],
    );
    expect([...map.keys()].sort()).toEqual([10, 20, 30]);
    expect(map.get(10)!.map((c) => c.id)).toEqual([1, 2]);
    expect(map.get(20)!.map((c) => c.id)).toEqual([1]);
    expect(map.get(30)!.map((c) => c.id)).toEqual([3]);
  });
});
