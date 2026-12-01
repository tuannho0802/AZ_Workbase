import {
  addIngest,
  diffClipIds,
  emptyRunDetails,
  parseRunDetails,
  RUN_LOGS_MAX,
  setBotReport,
} from './fanpage-kpi-run-details';

const sync = {
  postsCreated: 0,
  postsUpdated: 0,
  postsSkipped: 0,
  followers: 'none' as const,
};
const ingest = (date: string, clipCount: number) => ({
  date,
  isFinal: true,
  at: '2026-12-01T02:30:00.000Z',
  pages: [
    {
      fanpageId: 1,
      pageName: 'A',
      before: null,
      after: {
        clipCount,
        totalViews: 0,
        totalLikes: 0,
        totalComments: 0,
        followers: null,
      },
      newFollowers: null,
      clipsAdded: clipCount,
      clipsRemoved: 0,
      skippedOutsideWindow: 0,
      sync,
    },
  ],
});

describe('fanpage-kpi-run-details', () => {
  it('JSON hỏng/thiếu -> rỗng', () => {
    expect(parseRunDetails(null)).toEqual(emptyRunDetails());
    expect(parseRunDetails('{bad')).toEqual(emptyRunDetails());
    expect(parseRunDetails('{}')).toEqual(emptyRunDetails());
  });

  it('gửi lại cùng ngày + cùng Page trong 1 lượt -> thay bản cũ của Page đó, sắp theo ngày', () => {
    const d = emptyRunDetails();
    addIngest(d, ingest('2026-11-30', 1));
    addIngest(d, ingest('2026-11-29', 2));
    addIngest(d, ingest('2026-11-30', 5));
    expect(
      d.ingests.map((i) => [
        i.date,
        i.pages.length,
        i.pages[0].after.clipCount,
      ]),
    ).toEqual([
      ['2026-11-29', 1, 2],
      ['2026-11-30', 1, 5],
    ]);
  });

  it('bot gửi riêng từng Page cùng 1 ngày -> gộp các Page vào 1 mục ngày', () => {
    const d = emptyRunDetails();
    const a = ingest('2026-11-30', 1);
    const b = ingest('2026-11-30', 3);
    b.pages[0] = { ...b.pages[0], fanpageId: 2, pageName: 'B' };
    addIngest(d, a);
    addIngest(d, b);
    expect(d.ingests).toHaveLength(1);
    expect(
      d.ingests[0].pages.map((p) => [p.fanpageId, p.after.clipCount]),
    ).toEqual([
      [1, 1],
      [2, 3],
    ]);
  });

  it('báo cáo của bot: giữ phần ingest, cắt nhật ký tối đa', () => {
    const d = addIngest(emptyRunDetails(), ingest('2026-11-30', 1));
    const logs = Array.from({ length: RUN_LOGS_MAX + 10 }, (_, i) => ({
      at: '2026-12-01T02:30:00.000Z',
      msg: `b${i}`,
    }));
    setBotReport(d, {
      pages: [{ fanpageId: 1, name: 'A', ok: true, clipsFound: 1 }],
      logs,
    });
    expect(d.ingests).toHaveLength(1);
    expect(d.botPages).toHaveLength(1);
    expect(d.logs).toHaveLength(RUN_LOGS_MAX);
    expect(d.logs[d.logs.length - 1].msg).toBe(`b${RUN_LOGS_MAX + 9}`);
  });

  it('clip mới / mất giữa 2 lần quét', () => {
    expect(diffClipIds(['a', 'b'], ['b', 'c', 'd'])).toEqual({
      added: 2,
      removed: 1,
    });
  });
});
