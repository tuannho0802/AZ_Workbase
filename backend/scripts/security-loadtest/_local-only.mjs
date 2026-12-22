// Chặn chạy công cụ dồn dập vào bất kỳ máy nào KHÔNG phải máy local (tránh vô tình tấn công server thật).
export function assertLocal(base) {
  const host = new URL(base).hostname;
  if (!['127.0.0.1', 'localhost', '::1', '[::1]'].includes(host)) {
    console.error(`Từ chối: ${base} không phải localhost. Công cụ này CHỈ dùng cho backend chạy local.`);
    process.exit(2);
  }
}
