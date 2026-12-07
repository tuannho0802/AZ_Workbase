/**
 * Gom khách theo NGƯỜI NHẬN thông báo "đổi trạng thái hàng loạt": Sale phụ trách chính, Marketing phụ trách và các
 * Sale được chia (`customer_assignments` ACTIVE). Mỗi người nhận 1 danh sách khách (không trùng), giữ thứ tự id.
 */
export function groupCustomersByRecipient<
  C extends {
    id: number;
    salesUserId?: number | null;
    marketingUserId?: number | null;
  },
>(
  customers: C[],
  shared: { customerId: number; assignedToId: number }[],
): Map<number, C[]> {
  const out = new Map<number, C[]>();
  const add = (userId: number | null | undefined, c: C) => {
    if (typeof userId !== 'number') return;
    const list = out.get(userId) ?? [];
    if (!list.some((x) => x.id === c.id)) list.push(c);
    out.set(userId, list);
  };
  const byId = new Map(customers.map((c) => [c.id, c]));
  for (const c of [...customers].sort((a, b) => a.id - b.id)) {
    add(c.salesUserId, c);
    add(c.marketingUserId, c);
  }
  for (const a of shared) {
    const c = byId.get(a.customerId);
    if (c) add(a.assignedToId, c);
  }
  return out;
}
