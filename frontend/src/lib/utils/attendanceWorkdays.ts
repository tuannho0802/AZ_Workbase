/**
 * Ngày làm việc chuẩn của công ty: CHỈ Thứ 2 - Thứ 6 (T7, CN là ngày nghỉ - không tính chấm công, không tính vắng,
 * không tính vào Ngày công chuẩn). `dow` theo dayjs().day(): 0 = CN ... 6 = T7.
 */
export const isAttendanceWorkday = (dow: number): boolean => dow >= 1 && dow <= 5;

/** Số ngày làm việc (T2-T6) trong tháng có `daysInMonth` ngày, ngày 1 rơi vào thứ `firstDow` (0 = CN). */
export const countAttendanceWorkdays = (firstDow: number, daysInMonth: number): number => {
  let count = 0;
  for (let d = 0; d < daysInMonth; d++) {
    if (isAttendanceWorkday((firstDow + d) % 7)) count++;
  }
  return count;
};
