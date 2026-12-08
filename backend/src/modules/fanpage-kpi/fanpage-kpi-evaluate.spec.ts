import {
  cleanWorkDays,
  isKpiDay,
  DEFAULT_KPI_CONFIG,
  evaluateKpi,
  kpiForPage,
  parseKpiConfig,
} from './fanpage-kpi-evaluate';
import { kpiDateOf, kpiWindow, previousDate } from './fanpage-kpi-window';

describe('fanpage-kpi window', () => {
  it('khung 26/11 = 9:00 26/11 -> 9:00 27/11 giờ VN', () => {
    const { start, end } = kpiWindow('2026-11-26');
    expect(start.toISOString()).toBe('2026-11-26T02:00:00.000Z');
    expect(end.toISOString()).toBe('2026-11-27T02:00:00.000Z');
  });
  it('trước 9:00 VN thuộc ngày KPI hôm trước', () => {
    expect(kpiDateOf(new Date('2026-11-27T01:59:59Z'))).toBe('2026-11-26');
    expect(kpiDateOf(new Date('2026-11-27T02:00:00Z'))).toBe('2026-11-27');
  });
  it('previousDate qua đầu tháng', () => {
    expect(previousDate('2026-12-01')).toBe('2026-11-30');
  });
});

describe('fanpage-kpi evaluate', () => {
  it('GIÁ VÀNG 26/11 đạt với 3 clip / 1.000 view', () => {
    const r = evaluateKpi([1800, 3100, 1400], { minClips: 3, minViews: 1000 });
    expect(r.passed).toBe(true);
    expect(r.qualifiedClips).toBe(3);
  });
  it('thiếu clip / thiếu view', () => {
    expect(
      evaluateKpi([866, 785], { minClips: 3, minViews: 1000 }).reason,
    ).toBe('Mới đăng 2/3 clip');
    expect(
      evaluateKpi([900, 1500, 2000], { minClips: 3, minViews: 1000 }).reason,
    ).toBe('Chỉ 2/3 clip đạt 1.000 view');
  });
  it('KPI riêng từng Page, ô trống dùng mức chung', () => {
    const cfg = {
      mode: 'page' as const,
      all: { minClips: 3, minViews: 1000 },
      perPage: { '12': { minClips: 2 } },
    };
    expect(kpiForPage(cfg, 12)).toEqual({
      minClips: 2,
      minViews: 1000,
      custom: true,
    });
    expect(kpiForPage(cfg, 13)).toEqual({
      minClips: 3,
      minViews: 1000,
      custom: false,
    });
    expect(kpiForPage({ ...cfg, mode: 'all' }, 12).custom).toBe(false);
  });
  it('cấu hình cũ theo người (person) -> đọc thành KPI theo Page, Page kế thừa mức của người phụ trách', () => {
    const cfg = parseKpiConfig(
      JSON.stringify({
        mode: 'person',
        all: { minClips: 3, minViews: 1000 },
        perUser: { 5: { minViews: 500 } },
      }),
    );
    expect(cfg.mode).toBe('page');
    expect(kpiForPage(cfg, 12, 5)).toEqual({
      minClips: 3,
      minViews: 500,
      custom: true,
    });
    // Page đã có mức riêng thì ưu tiên mức của Page.
    expect(
      kpiForPage({ ...cfg, perPage: { 12: { minClips: 1 } } }, 12, 5),
    ).toEqual({ minClips: 1, minViews: 1000, custom: true });
  });
  it('settings hỏng -> mặc định', () => {
    expect(parseKpiConfig('{bad')).toEqual(DEFAULT_KPI_CONFIG);
    expect(parseKpiConfig(null)).toEqual(DEFAULT_KPI_CONFIG);
    expect(
      parseKpiConfig(
        JSON.stringify({
          mode: 'page',
          all: { minClips: 1, minViews: 5 },
          perPage: { 3: { minViews: -1 } },
        }),
      ),
    ).toEqual({
      mode: 'page',
      all: { minClips: 1, minViews: 5 },
      perPage: {},
      workDays: [1, 2, 3, 4, 5],
    });
  });

  it('ngày áp KPI: mặc định T2-T6; T7 / CN là ngày nghỉ; danh sách sai -> mặc định', () => {
    const cfg = parseKpiConfig(JSON.stringify({ mode: 'all', all: { minClips: 1, minViews: 5 } }));
    expect(isKpiDay(cfg, '2026-12-07')).toBe(true); // T2
    expect(isKpiDay(cfg, '2026-12-05')).toBe(false); // T7
    expect(isKpiDay(cfg, '2026-12-06')).toBe(false); // CN
    expect(parseKpiConfig(JSON.stringify({ mode: 'all', all: { minClips: 1, minViews: 5 }, workDays: [6, 0, 9, 6] })).workDays).toEqual([0, 6]);
    expect(cleanWorkDays([])).toEqual([1, 2, 3, 4, 5]);
  });
});
