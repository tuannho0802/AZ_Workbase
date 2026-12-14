/**
 * Forex Factory KHÔNG có bản tiếng Việt -> dịch tên các sự kiện kinh tế PHỔ BIẾN (hàm thuần). Không khớp mẫu nào -> null
 * (giao diện hiện tên gốc tiếng Anh). Giữ nguyên tên gốc ở cột `title` để đối chiếu.
 *
 * Cách dịch: tách hậu tố kỳ so sánh (m/m, y/y, q/q...) -> dịch phần chính theo bảng (khớp NGUYÊN cụm, ưu tiên cụm dài)
 * -> ghép lại. Các cụm "X Speaks", "Bank Holiday"... dịch theo mẫu.
 */
const SUFFIX: Array<[RegExp, string]> = [
  [/\s+m\/m$/i, ' (so với tháng trước)'],
  [/\s+y\/y$/i, ' (so với cùng kỳ)'],
  [/\s+q\/q$/i, ' (so với quý trước)'],
  [/\s+w\/w$/i, ' (so với tuần trước)'],
];

/** Cụm chính -> tiếng Việt (so khớp không phân biệt hoa thường, sau khi bỏ "Flash"/"Prelim"/"Final"/"Revised"). */
const PHRASES: Record<string, string> = {
  'non-farm employment change': 'Bảng lương phi nông nghiệp (NFP)',
  'adp non-farm employment change': 'Việc làm phi nông nghiệp ADP',
  'unemployment rate': 'Tỷ lệ thất nghiệp',
  'unemployment claims': 'Số đơn trợ cấp thất nghiệp',
  'claimant count change': 'Thay đổi số người nhận trợ cấp thất nghiệp',
  'employment change': 'Thay đổi việc làm',
  'average hourly earnings': 'Thu nhập bình quân theo giờ',
  'average earnings index 3m/y': 'Chỉ số thu nhập bình quân (3 tháng, so với cùng kỳ)',
  'jolts job openings': 'Số việc làm trống JOLTS',
  'cpi': 'Chỉ số giá tiêu dùng (CPI)',
  'core cpi': 'CPI lõi',
  'median cpi': 'CPI trung vị',
  'trimmed cpi': 'CPI cắt giảm',
  'ppi': 'Chỉ số giá sản xuất (PPI)',
  'core ppi': 'PPI lõi',
  'pce price index': 'Chỉ số giá PCE',
  'core pce price index': 'Chỉ số giá PCE lõi',
  'gdp': 'Tổng sản phẩm quốc nội (GDP)',
  'advance gdp': 'GDP sơ bộ',
  'prelim gdp': 'GDP sơ bộ',
  'final gdp': 'GDP chính thức',
  'gdp price index': 'Chỉ số giá GDP',
  'retail sales': 'Doanh số bán lẻ',
  'core retail sales': 'Doanh số bán lẻ lõi',
  'manufacturing pmi': 'PMI sản xuất',
  'services pmi': 'PMI dịch vụ',
  'ism manufacturing pmi': 'PMI sản xuất ISM',
  'ism services pmi': 'PMI dịch vụ ISM',
  'caixin manufacturing pmi': 'PMI sản xuất Caixin',
  'caixin services pmi': 'PMI dịch vụ Caixin',
  'composite pmi': 'PMI tổng hợp',
  'federal funds rate': 'Lãi suất Quỹ liên bang (Fed)',
  'fomc statement': 'Tuyên bố của FOMC',
  'fomc meeting minutes': 'Biên bản họp FOMC',
  'fomc press conference': 'Họp báo FOMC',
  'fomc economic projections': 'Dự báo kinh tế của FOMC',
  'main refinancing rate': 'Lãi suất tái cấp vốn chính (ECB)',
  'monetary policy statement': 'Tuyên bố chính sách tiền tệ',
  'ecb press conference': 'Họp báo ECB',
  'official bank rate': 'Lãi suất cơ bản (BoE)',
  'mpc official bank rate votes': 'Kết quả bỏ phiếu lãi suất của MPC (BoE)',
  'boj policy rate': 'Lãi suất chính sách (BoJ)',
  'boj press conference': 'Họp báo BoJ',
  'cash rate': 'Lãi suất tiền mặt (RBA)',
  'rba rate statement': 'Tuyên bố lãi suất của RBA',
  'overnight rate': 'Lãi suất qua đêm (BoC)',
  'boc rate statement': 'Tuyên bố lãi suất của BoC',
  'official cash rate': 'Lãi suất tiền mặt chính thức (RBNZ)',
  'snb policy rate': 'Lãi suất chính sách (SNB)',
  'trade balance': 'Cán cân thương mại',
  'current account': 'Tài khoản vãng lai',
  'building permits': 'Giấy phép xây dựng',
  'housing starts': 'Số nhà khởi công',
  'existing home sales': 'Doanh số nhà hiện có',
  'new home sales': 'Doanh số nhà mới',
  'pending home sales': 'Doanh số nhà chờ bán',
  'durable goods orders': 'Đơn hàng hàng hoá lâu bền',
  'core durable goods orders': 'Đơn hàng hàng hoá lâu bền lõi',
  'industrial production': 'Sản lượng công nghiệp',
  'prelim uom consumer sentiment': 'Niềm tin tiêu dùng UoM sơ bộ',
  'revised uom consumer sentiment': 'Niềm tin tiêu dùng UoM điều chỉnh',
  'uom consumer sentiment': 'Niềm tin tiêu dùng (UoM)',
  'cb consumer confidence': 'Niềm tin tiêu dùng (Conference Board)',
  'consumer confidence': 'Niềm tin tiêu dùng',
  'crude oil inventories': 'Tồn kho dầu thô',
  'natural gas storage': 'Tồn trữ khí tự nhiên',
  'empire state manufacturing index': 'Chỉ số sản xuất Empire State',
  'philly fed manufacturing index': 'Chỉ số sản xuất Philly Fed',
  'german ifo business climate': 'Chỉ số môi trường kinh doanh Ifo (Đức)',
  'ifo business climate': 'Chỉ số môi trường kinh doanh Ifo',
  'zew economic sentiment': 'Chỉ số tâm lý kinh tế ZEW',
  'german zew economic sentiment': 'Chỉ số tâm lý kinh tế ZEW (Đức)',
  'tankan manufacturing index': 'Chỉ số sản xuất Tankan',
  'treasury currency report': 'Báo cáo tiền tệ của Bộ Tài chính Mỹ',
  'beige book': 'Sách Be (Beige Book) của Fed',
  'retail sales ex autos': 'Doanh số bán lẻ trừ ô tô',
  'wage price index': 'Chỉ số giá tiền lương',
  'employment cost index': 'Chỉ số chi phí lao động',
  'personal spending': 'Chi tiêu cá nhân',
  'personal income': 'Thu nhập cá nhân',
  'industrial profits': 'Lợi nhuận công nghiệp',
  'fixed asset investment': 'Đầu tư tài sản cố định',
  'new loans': 'Cho vay mới',
  'm2 money supply': 'Cung tiền M2',
  'claimant count': 'Số người nhận trợ cấp thất nghiệp',
  'gdt price index': 'Chỉ số giá GDT (sữa)',
};

// Mẫu CỤ THỂ đứng trước mẫu chung "X Speaks" (khớp mẫu đầu tiên).
const PATTERNS: Array<[RegExp, (m: RegExpMatchArray) => string]> = [
  [/^bank holiday$/i, () => 'Ngày nghỉ lễ ngân hàng'],
  [/^(.+?) testifies$/i, (m) => `${m[1]} điều trần`],
  [/^(\d+)-y bond auction$/i, (m) => `Đấu giá trái phiếu ${m[1]} năm`],
  [/^(\d+)-y note auction$/i, (m) => `Đấu giá trái phiếu ${m[1]} năm`],
  [/^ecb president (.+?) speaks$/i, (m) => `Chủ tịch ECB ${m[1]} phát biểu`],
  [/^fed chair (.+?) speaks$/i, (m) => `Chủ tịch Fed ${m[1]} phát biểu`],
  [/^fomc member (.+?) speaks$/i, (m) => `Thành viên FOMC ${m[1]} phát biểu`],
  [/^boe gov (.+?) speaks$/i, (m) => `Thống đốc BoE ${m[1]} phát biểu`],
  [/^boj gov (.+?) speaks$/i, (m) => `Thống đốc BoJ ${m[1]} phát biểu`],
  [/^(.+?) speaks$/i, (m) => `${m[1]} phát biểu`],
];

/** Tiền tố quốc gia hay gặp trong tên sự kiện của FF (vd "German Prelim GDP"). */
const PREFIXES: Record<string, string> = {
  german: '(Đức)', french: '(Pháp)', italian: '(Ý)', spanish: '(Tây Ban Nha)', chinese: '(Trung Quốc)',
};
const STAGE: Record<string, string> = { flash: 'sơ bộ', prelim: 'sơ bộ', final: 'chính thức', revised: 'điều chỉnh', advance: 'sơ bộ' };

export function translateEventTitle(title: string): string | null {
  const raw = title.trim();
  for (const [re, fn] of PATTERNS) {
    const m = raw.match(re);
    if (m) return fn(m);
  }
  let core = raw;
  let suffix = '';
  for (const [re, vi] of SUFFIX) {
    if (re.test(core)) {
      core = core.replace(re, '');
      suffix = vi;
      break;
    }
  }
  const direct = PHRASES[core.toLowerCase()];
  if (direct) return direct + suffix;

  const words = core.split(/\s+/);
  let country = '';
  if (PREFIXES[words[0]?.toLowerCase()]) country = ' ' + PREFIXES[words.shift()!.toLowerCase()];
  let stage = '';
  if (STAGE[words[0]?.toLowerCase()]) stage = ' ' + STAGE[words.shift()!.toLowerCase()];
  const base = PHRASES[words.join(' ').toLowerCase()];
  return base ? `${base}${stage}${country}${suffix}` : null;
}

/** Tên tiền tệ / khu vực của FF -> nhãn tiếng Việt cho giao diện. */
export const CURRENCY_VI: Record<string, string> = {
  USD: 'Mỹ', EUR: 'Eurozone', GBP: 'Anh', JPY: 'Nhật Bản', AUD: 'Úc', NZD: 'New Zealand', CAD: 'Canada', CHF: 'Thuỵ Sĩ',
  CNY: 'Trung Quốc', ALL: 'Toàn cầu',
};
