/** Cài đặt KPI lưu ở `settings` (key `fanpage_kpi.config`). */
export interface KpiThreshold {
  minClips: number;
  minViews: number;
}
export interface FanpageKpiConfig {
  mode: 'all' | 'person';
  all: KpiThreshold;
  /** userId -> mức riêng; thiếu field nào thì dùng mức chung cho field đó. */
  perUser: Record<string, Partial<KpiThreshold>>;
}

export const DEFAULT_KPI_CONFIG: FanpageKpiConfig = {
  mode: 'all',
  all: { minClips: 3, minViews: 1000 },
  perUser: {},
};

export interface AppliedKpi extends KpiThreshold {
  /** true = đang dùng mức riêng của người phụ trách (ít nhất 1 field). */
  custom: boolean;
}

export function kpiForOwner(
  config: FanpageKpiConfig,
  ownerId: number | null,
): AppliedKpi {
  if (config.mode !== 'person' || ownerId == null)
    return { ...config.all, custom: false };
  const own = config.perUser[String(ownerId)] ?? {};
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

/** Đọc JSON trong settings một cách an toàn: hỏng/thiếu -> mặc định. */
export function parseKpiConfig(
  raw: string | null | undefined,
): FanpageKpiConfig {
  if (!raw) return structuredClone(DEFAULT_KPI_CONFIG);
  try {
    const v = JSON.parse(raw);
    const okNum = (n: unknown) => Number.isInteger(n) && (n as number) >= 0;
    if (!v || !v.all || !okNum(v.all.minClips) || !okNum(v.all.minViews))
      return structuredClone(DEFAULT_KPI_CONFIG);
    const perUser: FanpageKpiConfig['perUser'] = {};
    for (const [k, p] of Object.entries(
      (v.perUser ?? {}) as Record<string, Partial<KpiThreshold>>,
    )) {
      const entry: Partial<KpiThreshold> = {};
      if (okNum(p?.minClips)) entry.minClips = p.minClips;
      if (okNum(p?.minViews)) entry.minViews = p.minViews;
      if (Object.keys(entry).length) perUser[k] = entry;
    }
    return {
      mode: v.mode === 'person' ? 'person' : 'all',
      all: { minClips: v.all.minClips, minViews: v.all.minViews },
      perUser,
    };
  } catch {
    return structuredClone(DEFAULT_KPI_CONFIG);
  }
}
