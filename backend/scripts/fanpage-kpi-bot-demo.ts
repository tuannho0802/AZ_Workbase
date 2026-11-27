/**
 * Giả lập BOT gửi số liệu lên web qua API thật (`GET /fanpage-kpi-bot/pages` + `POST /fanpage-kpi-bot/ingest`).
 * Số liệu Page GIÁ VÀNG là số THẬT từ lần quét thử 26-27/11/2026; 3 Page còn lại là số MẪU.
 *
 * Yêu cầu: backend đang chạy (npm run start:dev) + `.env.development` có FANPAGE_KPI_BOT_SECRET.
 * Cách chạy:  npm run kpi:bot-demo        (đổi địa chỉ: KPI_API_URL=http://localhost:3001/api npm run kpi:bot-demo)
 */
import * as dotenv from 'dotenv';
dotenv.config({ path: '.env.development', quiet: true });

const API =
  process.env.KPI_API_URL ??
  `http://localhost:${process.env.PORT ?? 3001}/${process.env.API_PREFIX ?? 'api'}`;
const SECRET = process.env.FANPAGE_KPI_BOT_SECRET ?? '';

type Clip = {
  externalId: string;
  url?: string;
  title: string;
  publishedAt: string;
  views: number;
  viewsText?: string;
  likes: number;
  comments: number;
};
/** giờ VN "YYYY-MM-DD HH:mm" -> ISO */
const vn = (s: string) =>
  new Date(s.replace(' ', 'T') + ':00+07:00').toISOString();
const reel = (
  id: string,
  title: string,
  at: string,
  views: number,
  viewsText: string,
  likes: number,
  comments: number,
): Clip => ({
  externalId: id,
  url: `https://www.facebook.com/reel/${id}/`,
  title,
  publishedAt: vn(at),
  views,
  viewsText,
  likes,
  comments,
});
const sample = (
  n: string,
  at: string,
  views: number,
  likes: number,
  comments: number,
): Clip => ({
  externalId: `demo-${n}`,
  title: `Clip mẫu ${n}`,
  publishedAt: vn(at),
  views,
  likes,
  comments,
});

/** Theo tên Page -> theo ngày KPI -> { followers, clips } */
const DATA: Record<
  string,
  Record<string, { followers?: number; clips: Clip[] }>
> = {
  'GIÁ VÀNG': {
    '2026-11-26': {
      followers: 847,
      clips: [
        reel(
          '1712374920486450',
          'CẬP NHẬT GIÁ VÀNG HÔM NAY!',
          '2026-11-26 11:57',
          1800,
          '1,8K',
          12,
          3,
        ),
        reel(
          '1840564723928317',
          'VỪA MUA VÀNG LỖ NGAY 200K? CÓ NÊN MUA VÀNG LÚC NÀY?',
          '2026-11-26 13:21',
          3100,
          '3,1K',
          28,
          6,
        ),
        reel(
          '2610550339464717',
          'VÀNG THẾ GIỚI QUY ĐỔI RA TIỀN VIỆT THẤP HƠN VÀNG TRONG NƯỚC…',
          '2026-11-26 15:33',
          1400,
          '1,4K',
          7,
          1,
        ),
      ],
    },
    '2026-11-27': {
      clips: [
        reel(
          '1922967652472794',
          'TUẦN NÀY VÀNG THỦNG MỐC 3.500 ĐÔ…',
          '2026-11-27 09:41',
          866,
          '866',
          8,
          1,
        ),
        reel(
          '2427241948018000',
          'VÌ SAO VÀNG VIỆT NAM MẮC HƠN VÀNG THẾ GIỚI?',
          '2026-11-27 13:43',
          785,
          '785',
          6,
          0,
        ),
      ],
    },
  },
  'Page mẫu 1': {
    '2026-11-25': {
      followers: 1200,
      clips: [
        sample('P1', '2026-11-25 10:10', 1500, 14, 2),
        sample('P2', '2026-11-25 15:00', 1100, 9, 1),
        sample('P3', '2026-11-25 20:30', 1300, 10, 3),
      ],
    },
    '2026-11-26': {
      followers: 1224,
      clips: [
        sample('A', '2026-11-26 10:05', 2400, 31, 5),
        sample('B', '2026-11-26 14:40', 950, 9, 2),
        sample('C', '2026-11-26 19:12', 1650, 15, 4),
      ],
    },
    '2026-11-27': {
      followers: 1233,
      clips: [sample('J', '2026-11-27 11:15', 1400, 12, 3)],
    },
  },
  'Page mẫu 2': {
    '2026-11-25': {
      followers: 3100,
      clips: [
        sample('Q1', '2026-11-25 09:20', 3800, 40, 8),
        sample('Q2', '2026-11-25 13:00', 2600, 21, 4),
        sample('Q3', '2026-11-25 18:45', 1900, 16, 2),
      ],
    },
    '2026-11-26': {
      followers: 3111,
      clips: [
        sample('D', '2026-11-26 09:30', 4200, 56, 12),
        sample('E', '2026-11-26 16:20', 2900, 22, 7),
      ],
    },
    '2026-11-27': {
      followers: 3117,
      clips: [
        sample('K', '2026-11-27 10:00', 2200, 19, 4),
        sample('L', '2026-11-27 15:30', 1100, 8, 1),
      ],
    },
  },
  'Page mẫu 3': {
    '2026-11-25': {
      followers: 560,
      clips: [
        sample('V1', '2026-11-25 11:00', 900, 7, 1),
        sample('V2', '2026-11-25 16:00', 1200, 9, 2),
      ],
    },
    '2026-11-26': {
      followers: 598,
      clips: [
        sample('F', '2026-11-27 08:10', 1200, 10, 1),
        sample('G', '2026-11-26 12:00', 3500, 40, 9),
        sample('H', '2026-11-26 17:45', 2100, 18, 3),
        sample('I', '2026-11-26 21:30', 1300, 11, 2),
      ],
    },
    '2026-11-27': {
      followers: 612,
      clips: [
        sample('M', '2026-11-27 09:50', 1900, 21, 5),
        sample('N', '2026-11-27 13:05', 1250, 9, 2),
        sample('O', '2026-11-27 18:20', 600, 4, 0),
      ],
    },
  },
};

async function call(path: string, init?: RequestInit) {
  const res = await fetch(`${API}${path}`, {
    ...init,
    headers: {
      'content-type': 'application/json',
      'x-bot-secret': SECRET,
      ...(init?.headers ?? {}),
    },
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok)
    throw new Error(
      `${init?.method ?? 'GET'} ${path} -> ${res.status} ${JSON.stringify(body)}`,
    );
  return body;
}

async function main() {
  if (!SECRET)
    throw new Error('Thiếu FANPAGE_KPI_BOT_SECRET trong .env.development');
  const { pages } = (await call('/fanpage-kpi-bot/pages')) as {
    pages: { id: number; name: string; url: string }[];
  };
  console.log(
    `Bot lấy được ${pages.length} Page Facebook từ web:`,
    pages.map((p) => p.name).join(', '),
  );

  // Gửi theo thứ tự ngày để "Follower mới" so được với ngày trước.
  const now = Date.now();
  const dates = [
    ...new Set(Object.values(DATA).flatMap((d) => Object.keys(d))),
  ].sort();
  for (const date of dates) {
    const payloadPages = pages
      .filter((p) => DATA[p.name]?.[date])
      .map((p) => {
        const d = DATA[p.name][date];
        // Clip "đăng" sau thời điểm hiện tại chưa tồn tại thật -> bot không thấy.
        return {
          fanpageId: p.id,
          followers: d.followers,
          clips: d.clips.filter(
            (c) => new Date(c.publishedAt).getTime() <= now,
          ),
        };
      });
    if (!payloadPages.length) continue;
    const r = await call('/fanpage-kpi-bot/ingest', {
      method: 'POST',
      body: JSON.stringify({ date, pages: payloadPages }),
    });
    console.log(
      `Đã gửi ngày ${date} (${r.isFinal ? 'chốt' : 'tạm tính'}):`,
      r.pages
        .map(
          (p: { fanpageId: number; clips: number }) =>
            `Page ${p.fanpageId}=${p.clips} clip`,
        )
        .join(', '),
    );
  }
}

main().catch((e) => {
  console.error(e instanceof Error ? e.message : e);
  process.exit(1);
});
