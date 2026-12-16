import { BadRequestException } from '@nestjs/common';
import type { StatsDateWindow } from '../customers.service';

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function isValidDay(s: string): boolean {
  if (!DATE_RE.test(s)) return false;
  const d = new Date(`${s}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === s;
}

/**
 * STATS-SYNC-01: kỳ của Modal thẻ thống kê (`?from=YYYY-MM-DD&to=YYYY-MM-DD`, ngày VN, gồm cả 2 đầu).
 * Thiếu cả 2 -> undefined (giữ hành vi cũ). Thiếu 1 đầu / sai định dạng / ngược / dài hơn ~1 năm -> 400.
 */
export function parseStatsWindow(from?: string, to?: string): StatsDateWindow | undefined {
  if (!from && !to) return undefined;
  if (!from || !to || !isValidDay(from) || !isValidDay(to)) {
    throw new BadRequestException('Kỳ thống kê không hợp lệ (cần from và to dạng YYYY-MM-DD)');
  }
  if (from > to) throw new BadRequestException(`Kỳ thống kê ngược: ${from} > ${to}`);
  const days = (Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000;
  if (days > 366) throw new BadRequestException('Kỳ thống kê tối đa 1 năm');
  return { from, to };
}
