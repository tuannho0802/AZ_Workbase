/**
 * Cấu trúc JSON "chi tiết lượt quét" (bảng `fanpage_kpi_run_details`) + hàm THUẦN để gộp dữ liệu (dễ test).
 * Hai nguồn ghi vào cùng 1 lượt:
 *  1. Backend, mỗi lần bot gửi số liệu 1 ngày (`ingest` kèm `runId`): số liệu Page TRƯỚC và SAU, clip mới/mất.
 *  2. Bot, lúc báo kết thúc lượt (`finish` kèm `pages`, `logs`): Page nào quét OK/lỗi, clip theo ngày, nhật ký bước.
 */
import type { KpiSyncResult } from './fanpage-kpi-sync';
import type { KindUpdateCounts } from './fanpage-kpi-clips';

export const RUN_LOGS_MAX = 400;

export interface RunPageSnapshot {
  clipCount: number;
  /** Số bài viết (không tính reel / KPI). Lượt quét cũ không có. */
  postCount?: number;
  totalViews: number;
  totalLikes: number;
  totalComments: number;
  /** Có từ bản đọc lượt chia sẻ (lượt quét cũ không có). */
  totalShares?: number;
  followers: number | null;
}

export interface RunIngestPage {
  fanpageId: number;
  pageName: string;
  /** null = trước lượt này CHƯA có số liệu ngày đó. */
  before: RunPageSnapshot | null;
  after: RunPageSnapshot;
  newFollowers: number | null;
  /** Clip có trong lượt này mà lần quét trước chưa có / lần trước có mà lượt này không thấy. */
  clipsAdded: number;
  clipsRemoved: number;
  /** Bài viết mới / mất so với lần quét trước (lượt quét cũ không có). */
  postsAdded?: number;
  postsRemoved?: number;
  /** Clip bot gửi nhưng nằm ngoài khung giờ của ngày KPI (bị bỏ). */
  skippedOutsideWindow: number;
  sync: KpiSyncResult;
  /** true = bot gửi 0 clip đè lên ngày đang có clip -> server GIỮ NGUYÊN số liệu cũ (không ghi đè). */
  keptExisting?: boolean;
  /** Reel / bài viết gửi lên lần này: mới, được cập nhật số liệu hay không đổi (lượt quét cũ không có). */
  updates?: { clips: KindUpdateCounts; posts: KindUpdateCounts };
  /** true = gửi chế độ cập nhật (merge): không xoá mục khác của ngày (quét bù, tổng kết tuần). */
  merged?: boolean;
}

export interface RunIngest {
  date: string;
  isFinal: boolean;
  at: string;
  pages: RunIngestPage[];
}

export interface RunBotPageDate {
  date: string;
  clips: number;
  views: number;
}

export interface RunBotPage {
  fanpageId: number;
  name: string;
  ok: boolean;
  error?: string;
  /** Tổng clip đọc được trong khoảng thời gian cần quét. */
  clipsFound?: number;
  followers?: number | null;
  durationMs?: number;
  perDate?: RunBotPageDate[];
  /** Chẩn đoán của bot: thấy bao nhiêu video ở tab Reels/Video, bao nhiêu trong / ngoài khung giờ... */
  diag?: string;
  /** Page mới chưa có reel / video nào (chưa có số liệu) -> đánh dấu, bỏ qua kéo bù (bot v1.0.7+). */
  noReels?: boolean;
  /** Ngày KPI của reel đầu tiên Page đăng (bot đã cuộn hết danh sách) -> ngày trước đó không có số liệu (bot v1.0.7+). */
  firstReelDate?: string;
  /** Bot v1.2.0: link Page là link CHIA SẺ -> bot mở ra link thật (`saved` = web đã sửa link trong module Fanpage). */
  urlFixed?: { from: string; to: string; saved: boolean };
  /** Bot v1.2.0 (Tổng kết tuần): reel / bài viết của Page: mới - cập nhật - không đổi. */
  updates?: { clips: KindUpdateCounts; posts: KindUpdateCounts };
}

export interface RunLogLine {
  at: string;
  msg: string;
}

export interface RunDetails {
  ingests: RunIngest[];
  botPages: RunBotPage[] | null;
  logs: RunLogLine[];
}

export const emptyRunDetails = (): RunDetails => ({
  ingests: [],
  botPages: null,
  logs: [],
});

export function parseRunDetails(raw: string | null | undefined): RunDetails {
  if (!raw) return emptyRunDetails();
  try {
    const v = JSON.parse(raw) as Partial<RunDetails>;
    return {
      ingests: Array.isArray(v.ingests) ? v.ingests : [],
      botPages: Array.isArray(v.botPages) ? v.botPages : null,
      logs: Array.isArray(v.logs) ? v.logs : [],
    };
  } catch {
    return emptyRunDetails();
  }
}

/**
 * Thêm 1 lần gửi số liệu vào chi tiết lượt quét. Bot bản mới gửi RIÊNG từng Page ngay khi quét xong -> cùng 1 ngày
 * có nhiều lần gửi: GỘP các Page vào cùng mục ngày đó (Page gửi lại thì thay bản cũ của Page đó, không nhân đôi).
 */
export function addIngest(details: RunDetails, ingest: RunIngest): RunDetails {
  const existing = details.ingests.find((i) => i.date === ingest.date);
  if (!existing) {
    details.ingests = [...details.ingests, ingest].sort((a, b) =>
      a.date.localeCompare(b.date),
    );
    return details;
  }
  const incoming = new Set(ingest.pages.map((p) => p.fanpageId));
  existing.pages = [
    ...existing.pages.filter((p) => !incoming.has(p.fanpageId)),
    ...ingest.pages,
  ];
  existing.isFinal = ingest.isFinal;
  existing.at = ingest.at;
  return details;
}

export function setBotReport(
  details: RunDetails,
  report: { pages?: RunBotPage[]; logs?: RunLogLine[] },
): RunDetails {
  if (report.pages) details.botPages = report.pages;
  if (report.logs) details.logs = report.logs.slice(-RUN_LOGS_MAX);
  return details;
}

/** Số clip mới / mất giữa 2 lần quét cùng (Page, ngày). */
export function diffClipIds(
  before: string[],
  after: string[],
): { added: number; removed: number } {
  const b = new Set(before);
  const a = new Set(after);
  return {
    added: [...a].filter((id) => !b.has(id)).length,
    removed: [...b].filter((id) => !a.has(id)).length,
  };
}
