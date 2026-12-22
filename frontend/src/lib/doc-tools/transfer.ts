/** Danh sách buffer để transfer (tránh nhân đôi bộ nhớ với file lớn). */
export function transferablesOf(value: unknown, acc: Set<ArrayBuffer> = new Set()): ArrayBuffer[] {
  if (value instanceof Uint8Array) {
    if (value.buffer instanceof ArrayBuffer) acc.add(value.buffer);
  } else if (Array.isArray(value)) {
    value.forEach((v) => transferablesOf(v, acc));
  } else if (value && typeof value === 'object') {
    Object.values(value).forEach((v) => transferablesOf(v, acc));
  }
  return [...acc];
}
