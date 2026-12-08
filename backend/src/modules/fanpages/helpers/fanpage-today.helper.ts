import { CadenceState } from './fanpage-cadence.helper';

/**
 * Phân nhóm Page cho tab "Hôm nay" + badge sidebar - HÀM THUẦN (PLAN 8.4, X2/X16).
 * Cùng đọc `cadence.state` đã tính ở `fanpage-cadence.helper` (FE KHÔNG tự tính lại).
 *
 * - `needAction`      : Page theo dõi, CHƯA đăng hôm nay, state `silent` hoặc `at_risk`.
 * - `postedYesterday` : Page theo dõi ĐÃ có bài HÔM QUA (bot chốt ngày hôm qua vào sáng nay - số hôm nay còn tạm tính).
 * - `ok`              : Page theo dõi còn lại (`ok`, `new`) - hiện thu gọn.
 * Page không theo dõi (`paused`) KHÔNG xuất hiện ở đâu cả.
 */
export type TodayGroup = 'needAction' | 'postedYesterday' | 'ok';

export interface TodayClassifiable {
    isTracked: boolean;
    cadence: {
        state: CadenceState;
        daysSinceLastPost: number | null;
        weekCount: number;
        target: number | null;
        postedToday: boolean;
        postedYesterday?: boolean;
    };
}

export function classifyToday(p: TodayClassifiable): TodayGroup | null {
    if (!p.isTracked || p.cadence.state === 'paused') return null;
    // Đã có bài hôm nay (bot quét lượt tối) -> không cần nhắc nữa.
    if (!p.cadence.postedToday && (p.cadence.state === 'silent' || p.cadence.state === 'at_risk')) return 'needAction';
    // Bot chốt số liệu NGÀY HÔM QUA vào sáng nay -> "Đã đăng hôm qua" là mốc chắc chắn (số hôm nay còn đang tạm tính).
    if (p.cadence.postedYesterday) return 'postedYesterday';
    return 'ok';
}

/** Số bài còn thiếu để đạt mục tiêu tuần (>= 0; không đặt mục tiêu = 0). */
export function postsNeeded(c: Pick<TodayClassifiable['cadence'], 'target' | 'weekCount'>): number {
    return c.target == null ? 0 : Math.max(0, c.target - c.weekCount);
}

/**
 * Thứ tự khẩn cấp trong nhóm `needAction`: `silent` trước `at_risk`;
 * `silent`: chưa từng đăng (daysSince = null) trước, rồi số ngày im lặng GIẢM dần;
 * `at_risk`: thiếu nhiều bài hơn trước. Ngang nhau -> ổn định theo thứ tự đầu vào (Array.sort ổn định từ ES2019).
 */
export function compareNeedAction(a: TodayClassifiable, b: TodayClassifiable): number {
    const rank = (x: TodayClassifiable) => (x.cadence.state === 'silent' ? 0 : 1);
    if (rank(a) !== rank(b)) return rank(a) - rank(b);
    if (a.cadence.state === 'silent') {
        const da = a.cadence.daysSinceLastPost ?? Number.POSITIVE_INFINITY;
        const db = b.cadence.daysSinceLastPost ?? Number.POSITIVE_INFINITY;
        return db === da ? 0 : db > da ? 1 : -1;
    }
    return postsNeeded(b.cadence) - postsNeeded(a.cadence);
}

export interface TodayGroups<T> {
    needAction: T[];
    postedYesterday: T[];
    ok: T[];
}

/** Chia danh sách thành 3 nhóm; `needAction` đã sắp theo mức khẩn. Không đổi mảng đầu vào. */
export function groupToday<T extends TodayClassifiable>(items: ReadonlyArray<T>): TodayGroups<T> {
    const out: TodayGroups<T> = { needAction: [], postedYesterday: [], ok: [] };
    for (const it of items) {
        const g = classifyToday(it);
        if (g) out[g].push(it);
    }
    out.needAction.sort(compareNeedAction);
    return out;
}