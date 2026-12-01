/** Cài đặt KPI lưu ở `settings` (key `fanpage_kpi.config`). */
export interface KpiThreshold {
  minClips: number;
  minViews: number;
}

/**
 * KPI áp cho TỪNG PAGE (không phải cho người phụ trách):
 *  - mode `all`:  mọi Page dùng chung `all`.
 *  - mode `page`: Page có mức riêng trong `perPage[fanpageId]`; thiếu field nào thì dùng mức chung cho field đó.
 * `legacyPerUser`: cấu hình CŨ (KPI riêng từng người, mode `person`) - chỉ đọc để không mất mức đã đặt; Page chưa có
 * mức riêng sẽ kế thừa mức của người phụ trách chính. Lưu lại Cài đặt KPI là chuyển hẳn sang `perPage`.
 */
export interface FanpageKpiConfig {
  mode: 'all' | 'page';
  all: KpiThreshold;
  /** fanpageId -> mức riêng; thiếu field nào thì dùng mức chung cho field đó. */
  perPage: Record<string, Partial<KpiThreshold>>;
  legacyPerUser?: Record<string, Partial<KpiThreshold>>;
}

export const DEFAULT_KPI_CONFIG: FanpageKpiConfig = {
  mode: 'all',
  all: { minClips: 3, minViews: 1000 },
  perPage: {},
};

export interface AppliedKpi extends KpiThreshold {
  /** true = Page đang dùng mức riêng (ít nhất 1 field). */
  custom: boolean;
}

/** Mức KPI áp cho 1 Page. `ownerId` chỉ dùng để đọc cấu hình CŨ theo người (legacyPerUser). */
export function kpiForPage(
  config: FanpageKpiConfig,
  fanpageId: number,
  ownerId: number | null = null,
): AppliedKpi {
  if (config.mode !== 'page') return { ...config.all, custom: false };
  const own =
    config.perPage[String(fanpageId)] ??
    (ownerId != null ? config.legacyPerUser?.[String(ownerId)] : undefined) ??
    {};
  const hasClips = Number.isInteger(own.minClips);
  const hasViews = Number.isInteger(own.minViews);
  return {
    minClips: hasClips ? (own.minClips as number) : config.all.minClips,
    minViews: hasViews ? (own.minViews as number) : config.all.minViews,
    custom: hasClips || hasViews,
  };
}

export interface KpiResult {
  passed: boolean;
  /** Số clip đạt mức view tối thiểu. */
  qualifiedClips: number;
  reason: string;
}

const fmt = (n: number) => n.toLocaleString('vi-VN');

/** Đạt khi số clip có view >= minViews lớn hơn hoặc bằng minClips. */
export function evaluateKpi(clipViews: number[], kpi: KpiThreshold): KpiResult {
  const qualified = clipViews.filter((v) => v >= kpi.minViews).length;
  const passed = qualified >= kpi.minClips;
  let reason: string;
  if (passed)
    reason = `${qualified} clip đạt ${fmt(kpi.minViews)} view (cần ${kpi.minClips})`;
  else if (clipViews.length < kpi.minClips)
    reason = `Mới đăng ${clipViews.length}/${kpi.minClips} clip`;
  else
    reason = `Chỉ ${qualified}/${kpi.minClips} clip đạt ${fmt(kpi.minViews)} view`;
  return { passed, qualifiedClips: qualified, reason };
}

const okNum = (n: unknown) => Number.isInteger(n) && (n as number) >= 0;

function parseThresholdMap(
  raw: unknown,
): Record<string, Partial<KpiThreshold>> {
  const out: Record<string, Partial<KpiThreshold>> = {};
  for (const [k, p] of Object.entries(
    (raw ?? {}) as Record<string, Partial<KpiThreshold>>,
  )) {
    const entry: Partial<KpiThreshold> = {};
    if (okNum(p?.minClips)) entry.minClips = p.minClips;
    if (okNum(p?.minViews)) entry.minViews = p.minViews;
    if (Object.keys(entry).length) out[k] = entry;
  }
  return out;
}

/** Đọc JSON trong settings một cách an toàn: hỏng/thiếu -> mặc định. Cấu hình cũ `person` -> `page` + legacyPerUser. */
export function parseKpiConfig(
  raw: string | null | undefined,
): FanpageKpiConfig {
  if (!raw) return structuredClone(DEFAULT_KPI_CONFIG);
  try {
    const v = JSON.parse(raw) as {
      mode?: unknown;
      all?: { minClips?: unknown; minViews?: unknown };
      perPage?: unknown;
      perUser?: unknown;
    } | null;
    if (!v || !v.all || !okNum(v.all.minClips) || !okNum(v.all.minViews))
      return structuredClone(DEFAULT_KPI_CONFIG);
    const perPage = parseThresholdMap(v.perPage);
    const legacyPerUser = parseThresholdMap(v.perUser);
    const config: FanpageKpiConfig = {
      mode: v.mode === 'page' || v.mode === 'person' ? 'page' : 'all',
      all: {
        minClips: v.all.minClips as number,
        minViews: v.all.minViews as number,
      },
      perPage,
    };
    if (Object.keys(legacyPerUser).length) config.legacyPerUser = legacyPerUser;
    return config;
  } catch {
    return structuredClone(DEFAULT_KPI_CONFIG);
  }
}
