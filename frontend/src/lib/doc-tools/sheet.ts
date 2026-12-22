/**
 * Đọc bảng tính để IN ra PDF - tự viết trên fflate + DOMParser, KHÔNG dùng SheetJS (bản trên npm 0.18.5 đã ngừng
 * cập nhật và dính lỗ hổng prototype pollution/ReDoS) hay ExcelJS (~1 MB). Chỉ lấy GIÁ TRỊ hiển thị, ô gộp, cột/dòng
 * ẩn; không tính lại công thức (dùng kết quả Excel đã lưu sẵn trong file), không lấy màu/viền/ảnh/biểu đồ.
 */
import { unzipSync } from 'fflate';
import { DocToolError } from './errors';

export interface SheetMerge {
  r: number;
  c: number;
  rowSpan: number;
  colSpan: number;
}

export interface SheetData {
  name: string;
  /** Lưới giá trị đã định dạng (chỉ dòng/cột đang hiện). */
  rows: string[][];
  merges: SheetMerge[];
  /** Độ rộng tương đối từng cột (đơn vị "ký tự" của Excel). */
  colWidths: number[];
  hidden: boolean;
}

/** Chặn file nén "bom" (vài KB nén -> vài GB giải nén) làm treo tab. */
const MAX_UNZIPPED = 300 * 1024 * 1024;
/** Giới hạn ô để trang in không quá nặng. */
export const MAX_CELLS = 200_000;

const NS_MAIN = 'http://schemas.openxmlformats.org/spreadsheetml/2006/main';

function parseXml(text: string): Document {
  const doc = new DOMParser().parseFromString(text, 'application/xml');
  if (doc.getElementsByTagName('parsererror').length) throw new DocToolError('File Excel bị hỏng (XML không hợp lệ).');
  return doc;
}

const els = (root: Document | Element, tag: string) => Array.from(root.getElementsByTagNameNS(NS_MAIN, tag));
const first = (root: Document | Element, tag: string) => root.getElementsByTagNameNS(NS_MAIN, tag)[0] as Element | undefined;
const directChildren = (el: Element, tag: string) => Array.from(el.children).filter((c) => c.localName === tag);

/** "B12" -> {r: 11, c: 1} */
export function cellRef(ref: string): { r: number; c: number } | null {
  const m = /^\$?([A-Z]{1,3})\$?(\d+)$/.exec(ref.toUpperCase());
  if (!m) return null;
  let c = 0;
  for (const ch of m[1]) c = c * 26 + (ch.charCodeAt(0) - 64);
  return { r: Number(m[2]) - 1, c: c - 1 };
}

const BUILTIN_DATE_FMTS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 30, 36, 45, 46, 47, 50, 57]);
const BUILTIN_PERCENT_FMTS = new Set([9, 10]);

/** Mã định dạng tuỳ chỉnh có phải ngày/giờ: bỏ phần trong "..." và [...] rồi tìm d/m/y/h/s. */
export function isDateFormat(code: string): boolean {
  const stripped = code.replace(/"[^"]*"/g, '').replace(/\[[^\]]*\]/g, '').replace(/\\./g, '');
  return /[dmyhs]/i.test(stripped) && !/^[#0.,\s%E+-]*$/i.test(stripped);
}

const pad = (n: number) => String(n).padStart(2, '0');

/** Số seri ngày Excel (hệ 1900) -> "dd/mm/yyyy[ hh:mm]". */
export function excelSerialToText(serial: number, date1904 = false): string {
  if (!Number.isFinite(serial)) return '';
  const days = Math.floor(serial);
  const frac = serial - days;
  // Excel coi 1900 là năm nhuận (lỗi Lotus) -> từ 01/03/1900 trở đi lệch 1 ngày.
  const base = date1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 31);
  const offset = date1904 ? days : days > 59 ? days - 1 : days;
  const d = new Date(base + offset * 86_400_000);
  const dateText = `${pad(d.getUTCDate())}/${pad(d.getUTCMonth() + 1)}/${d.getUTCFullYear()}`;
  const secs = Math.round(frac * 86_400);
  if (secs === 0 || secs === 86_400) return days === 0 ? '00:00' : dateText;
  const timeText = `${pad(Math.floor(secs / 3600))}:${pad(Math.floor((secs % 3600) / 60))}`;
  return days === 0 ? timeText : `${dateText} ${timeText}`;
}

export function formatNumber(v: number): string {
  if (Number.isInteger(v)) return String(v);
  return String(Number(v.toPrecision(12)));
}

function resolveTarget(target: string): string {
  if (target.startsWith('/')) return target.slice(1);
  // Đích tương đối so với xl/
  const parts = `xl/${target}`.split('/');
  const out: string[] = [];
  for (const p of parts) {
    if (p === '..') out.pop();
    else if (p !== '.') out.push(p);
  }
  return out.join('/');
}

function readSharedStrings(xml: string | undefined): string[] {
  if (!xml) return [];
  const doc = parseXml(xml);
  return els(doc, 'si').map((si) => {
    // Bỏ phiên âm (rPh) - chỉ lấy <t> trực tiếp và trong <r>.
    const direct = directChildren(si, 't');
    const runs = directChildren(si, 'r').flatMap((r) => directChildren(r, 't'));
    return [...direct, ...runs].map((t) => t.textContent ?? '').join('');
  });
}

interface StyleInfo {
  date: boolean;
  percent: boolean;
}

function readStyles(xml: string | undefined): StyleInfo[] {
  if (!xml) return [];
  const doc = parseXml(xml);
  const custom = new Map<number, string>();
  els(doc, 'numFmt').forEach((f) => custom.set(Number(f.getAttribute('numFmtId')), f.getAttribute('formatCode') ?? ''));
  const cellXfs = first(doc, 'cellXfs');
  if (!cellXfs) return [];
  return directChildren(cellXfs, 'xf').map((xf) => {
    const id = Number(xf.getAttribute('numFmtId') ?? 0);
    const code = custom.get(id);
    return {
      date: code !== undefined ? isDateFormat(code) : BUILTIN_DATE_FMTS.has(id),
      percent: code !== undefined ? /%/.test(code.replace(/"[^"]*"/g, '')) : BUILTIN_PERCENT_FMTS.has(id),
    };
  });
}

export function readXlsx(bytes: Uint8Array): SheetData[] {
  let files: Record<string, Uint8Array>;
  try {
    let total = 0;
    files = unzipSync(bytes, {
      filter: (f) => {
        const want = f.name === 'xl/workbook.xml' || f.name === 'xl/_rels/workbook.xml.rels' || f.name === 'xl/sharedStrings.xml' || f.name === 'xl/styles.xml' || /^xl\/worksheets\/[^/]+\.xml$/.test(f.name);
        if (!want) return false;
        total += f.originalSize;
        if (total > MAX_UNZIPPED) throw new DocToolError('File Excel giải nén ra quá lớn (> 300 MB), không xử lý trên trình duyệt được.');
        return true;
      },
    });
  } catch (e) {
    if (e instanceof DocToolError) throw e;
    throw new DocToolError('File Excel bị hỏng hoặc có mật khẩu (Excel mã hoá file khi đặt mật khẩu mở).');
  }
  const text = (name: string) => (files[name] ? new TextDecoder().decode(files[name]) : undefined);
  const wbXml = text('xl/workbook.xml');
  if (!wbXml) throw new DocToolError('Không phải file Excel .xlsx hợp lệ (thiếu workbook).');
  const wb = parseXml(wbXml);
  const date1904 = ['1', 'true'].includes(first(wb, 'workbookPr')?.getAttribute('date1904') ?? '');
  const rels = new Map<string, string>();
  const relsXml = text('xl/_rels/workbook.xml.rels');
  if (relsXml) {
    const relDoc = parseXml(relsXml);
    Array.from(relDoc.getElementsByTagName('Relationship')).forEach((r) => rels.set(r.getAttribute('Id') ?? '', resolveTarget(r.getAttribute('Target') ?? '')));
  }
  const shared = readSharedStrings(text('xl/sharedStrings.xml'));
  const styles = readStyles(text('xl/styles.xml'));

  return els(wb, 'sheet').map((s, i) => {
    const rid = s.getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships', 'id') ?? s.getAttribute('r:id') ?? '';
    const path = rels.get(rid) ?? `xl/worksheets/sheet${i + 1}.xml`;
    const xml = text(path);
    const name = s.getAttribute('name') ?? `Sheet${i + 1}`;
    const hidden = (s.getAttribute('state') ?? 'visible') !== 'visible';
    if (!xml) return { name, rows: [], merges: [], colWidths: [], hidden };
    return { name, hidden, ...readWorksheet(parseXml(xml), shared, styles, date1904) };
  });
}

function readWorksheet(doc: Document, shared: string[], styles: StyleInfo[], date1904: boolean): Omit<SheetData, 'name' | 'hidden'> {
  const grid = new Map<number, Map<number, string>>();
  const hiddenRows = new Set<number>();
  const hiddenCols = new Set<number>();
  const widths = new Map<number, number>();
  let maxR = -1;
  let maxC = -1;
  let cells = 0;

  els(doc, 'col').forEach((col) => {
    const min = Number(col.getAttribute('min')) - 1;
    const max = Math.min(Number(col.getAttribute('max')) - 1, 16383);
    for (let c = min; c <= max && c - min < 500; c++) {
      if (col.getAttribute('hidden') === '1' || col.getAttribute('hidden') === 'true') hiddenCols.add(c);
      const w = Number(col.getAttribute('width'));
      if (w > 0) widths.set(c, w);
    }
  });

  const sheetData = first(doc, 'sheetData');
  for (const row of sheetData ? directChildren(sheetData, 'row') : []) {
    const r = Number(row.getAttribute('r')) - 1;
    if (row.getAttribute('hidden') === '1' || row.getAttribute('hidden') === 'true') hiddenRows.add(r);
    let nextC = 0;
    for (const c of directChildren(row, 'c')) {
      const ref = cellRef(c.getAttribute('r') ?? '');
      const rr = ref?.r ?? r;
      const cc = ref?.c ?? nextC;
      nextC = cc + 1;
      const t = c.getAttribute('t') ?? 'n';
      const v = directChildren(c, 'v')[0]?.textContent ?? '';
      let value = '';
      if (t === 's') value = shared[Number(v)] ?? '';
      else if (t === 'inlineStr') {
        const is = directChildren(c, 'is')[0];
        value = is ? [...directChildren(is, 't'), ...directChildren(is, 'r').flatMap((x) => directChildren(x, 't'))].map((x) => x.textContent ?? '').join('') : '';
      } else if (t === 'b') value = v === '1' ? 'TRUE' : v ? 'FALSE' : '';
      else if (t === 'str' || t === 'e') value = v;
      else if (v !== '') {
        const num = Number(v);
        const st = styles[Number(c.getAttribute('s') ?? 0)];
        if (st?.date) value = excelSerialToText(num, date1904);
        else if (st?.percent) value = `${formatNumber(num * 100)}%`;
        else value = Number.isFinite(num) ? formatNumber(num) : v;
      }
      if (value === '') continue;
      if (++cells > MAX_CELLS) throw new DocToolError(`Trang tính quá lớn (hơn ${MAX_CELLS.toLocaleString('vi-VN')} ô có dữ liệu). Hãy chia nhỏ file hoặc in từ Excel.`);
      if (!grid.has(rr)) grid.set(rr, new Map());
      grid.get(rr)!.set(cc, value);
      maxR = Math.max(maxR, rr);
      maxC = Math.max(maxC, cc);
    }
  }

  const merges: { r1: number; c1: number; r2: number; c2: number }[] = [];
  els(doc, 'mergeCell').forEach((m) => {
    const [a, b] = (m.getAttribute('ref') ?? '').split(':');
    const s = cellRef(a ?? '');
    const e = cellRef(b ?? a ?? '');
    if (s && e) {
      merges.push({ r1: s.r, c1: s.c, r2: e.r, c2: e.c });
      // Ô gộp kéo dài vùng in kể cả khi ô cuối trống.
      if (grid.get(s.r)?.has(s.c)) {
        maxR = Math.max(maxR, e.r);
        maxC = Math.max(maxC, e.c);
      }
    }
  });

  const visRows = Array.from({ length: maxR + 1 }, (_, i) => i).filter((i) => !hiddenRows.has(i));
  const visCols = Array.from({ length: maxC + 1 }, (_, i) => i).filter((i) => !hiddenCols.has(i));
  const rowPos = new Map(visRows.map((r, i) => [r, i]));
  const colPos = new Map(visCols.map((c, i) => [c, i]));
  const rows = visRows.map((r) => visCols.map((c) => grid.get(r)?.get(c) ?? ''));
  const outMerges: SheetMerge[] = [];
  for (const m of merges) {
    const r = rowPos.get(m.r1);
    const c = colPos.get(m.c1);
    if (r === undefined || c === undefined) continue;
    const rowSpan = visRows.filter((x) => x >= m.r1 && x <= m.r2).length;
    const colSpan = visCols.filter((x) => x >= m.c1 && x <= m.c2).length;
    if (rowSpan > 1 || colSpan > 1) outMerges.push({ r, c, rowSpan, colSpan });
  }
  return { rows, merges: outMerges, colWidths: visCols.map((c) => widths.get(c) ?? 8.43) };
}

/** Tách CSV (RFC 4180): ngoặc kép, xuống dòng trong ô, tự đoán dấu phân cách , ; hoặc tab. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^\ufeff/, '');
  const firstLine = src.slice(0, src.indexOf('\n') >= 0 ? src.indexOf('\n') : src.length);
  const best = [',', ';', '\t']
    .map((d) => ({ d, n: firstLine.split(d).length - 1 }))
    .reduce((a, b) => (b.n > a.n ? b : a));
  const delim = best.n > 0 ? best.d : ',';
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQuotes = false;
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else inQuotes = false;
      } else field += ch;
    } else if (ch === '"' && field === '') inQuotes = true;
    else if (ch === delim) {
      row.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && src[i + 1] === '\n') i++;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else field += ch;
    if (rows.length > MAX_CELLS) throw new DocToolError('File CSV quá lớn để in trên trình duyệt.');
  }
  if (field !== '' || row.length) {
    row.push(field);
    rows.push(row);
  }
  const width = Math.max(0, ...rows.map((r) => r.length));
  return rows.map((r) => (r.length < width ? [...r, ...Array(width - r.length).fill('')] : r));
}

/** CSV xuất từ Excel tiếng Việt có thể là UTF-8 hoặc Windows-1258 - thử UTF-8 nghiêm ngặt trước. */
export function decodeText(bytes: Uint8Array): string {
  try {
    return new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    try {
      return new TextDecoder('windows-1258').decode(bytes);
    } catch {
      return new TextDecoder('utf-8').decode(bytes);
    }
  }
}

export function csvToSheet(name: string, bytes: Uint8Array): SheetData {
  const rows = parseCsv(decodeText(bytes));
  if (rows.length * (rows[0]?.length ?? 0) > MAX_CELLS) throw new DocToolError('File CSV quá lớn để in trên trình duyệt.');
  return { name, rows, merges: [], colWidths: (rows[0] ?? []).map(() => 10), hidden: false };
}
