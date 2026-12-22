/**
 * Word -> PDF và Excel -> PDF bằng chính bộ in của trình duyệt ("Lưu thành PDF"): không cần thư viện tạo PDF hay
 * nhúng font tiếng Việt, chữ trong PDF chọn/copy được, ngắt trang + lặp dòng tiêu đề bảng do trình duyệt lo.
 * In trong 1 iframe ẩn có `sandbox` (không chạy script) chứa HTML đã escape.
 */
import { escapeXml as escapeHtml } from './docx-writer';
import type { SheetData } from './sheet';

export { escapeHtml };

export type PaperOrientation = 'portrait' | 'landscape';

export interface SheetPrintOptions {
  orientation: PaperOrientation;
  /** Lặp dòng đầu tiên ở đầu mỗi trang in. */
  repeatHeader: boolean;
  gridlines: boolean;
  /** Cỡ chữ (px) - nhỏ lại để bảng rộng vừa khổ giấy. */
  fontSize: number;
  /** In tên trang tính làm tiêu đề trước mỗi bảng. */
  showSheetName: boolean;
}

function sheetTableHtml(sheet: SheetData, opts: SheetPrintOptions): string {
  const covered = new Set<string>();
  const spanAt = new Map<string, { rowSpan: number; colSpan: number }>();
  for (const m of sheet.merges) {
    spanAt.set(`${m.r}:${m.c}`, m);
    for (let r = m.r; r < m.r + m.rowSpan; r++) for (let c = m.c; c < m.c + m.colSpan; c++) if (r !== m.r || c !== m.c) covered.add(`${r}:${c}`);
  }
  const totalWidth = sheet.colWidths.reduce((a, b) => a + b, 0) || 1;
  const cols = sheet.colWidths.map((w) => `<col style="width:${((w / totalWidth) * 100).toFixed(2)}%">`).join('');
  const rowHtml = (row: string[], r: number, tag: 'td' | 'th') =>
    `<tr>${row
      .map((v, c) => {
        if (covered.has(`${r}:${c}`)) return '';
        const span = spanAt.get(`${r}:${c}`);
        const attrs = span ? `${span.rowSpan > 1 ? ` rowspan="${span.rowSpan}"` : ''}${span.colSpan > 1 ? ` colspan="${span.colSpan}"` : ''}` : '';
        const numeric = /^-?[\d.,]+%?$/.test(v.trim()) ? ' class="n"' : '';
        return `<${tag}${attrs}${numeric}>${escapeHtml(v).replace(/\n/g, '<br>')}</${tag}>`;
      })
      .join('')}</tr>`;
  // Dòng đầu chỉ được lặp nếu không có ô gộp xuyên từ dòng 1 xuống dòng 2 (thead không chứa được rowspan lấn sang tbody).
  const canRepeat = opts.repeatHeader && sheet.rows.length > 1 && !sheet.merges.some((m) => m.r === 0 && m.rowSpan > 1);
  const head = canRepeat ? `<thead>${rowHtml(sheet.rows[0], 0, 'th')}</thead>` : '';
  const body = sheet.rows
    .map((row, r) => (canRepeat && r === 0 ? '' : rowHtml(row, r, 'td')))
    .join('');
  const title = opts.showSheetName ? `<h2>${escapeHtml(sheet.name)}</h2>` : '';
  return `<section>${title}<table class="${opts.gridlines ? 'grid' : ''}"><colgroup>${cols}</colgroup>${head}<tbody>${body}</tbody></table></section>`;
}

export function sheetsToHtml(sheets: SheetData[], title: string, opts: SheetPrintOptions): string {
  const css = `@page{size:A4 ${opts.orientation};margin:10mm}
*{box-sizing:border-box}
body{margin:0;font-family:"Be Vietnam Pro","Segoe UI",Arial,sans-serif;font-size:${opts.fontSize}px;color:#000}
section{break-after:page}section:last-child{break-after:auto}
h2{font-size:${opts.fontSize + 3}px;margin:0 0 6px}
table{border-collapse:collapse;width:100%;table-layout:fixed}
td,th{padding:2px 4px;vertical-align:top;overflow-wrap:anywhere;text-align:left}
th{font-weight:600;background:#f2f2f2}
td.n,th.n{text-align:right;white-space:nowrap}
table.grid td,table.grid th{border:0.5pt solid #999}
thead{display:table-header-group}
tr{break-inside:avoid}`;
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title><style>${css}</style></head><body>${sheets
    .map((s) => sheetTableHtml(s, opts))
    .join('')}</body></html>`;
}

/**
 * Mở hộp thoại In cho 1 tài liệu HTML. Người dùng chọn "Lưu thành PDF"/"Microsoft Print to PDF" để có file.
 * Trả về ngay khi hộp thoại đã mở; iframe được dọn khi trình duyệt báo `afterprint` (hoặc sau 5 phút).
 */
export function printHtml(html: string): Promise<void> {
  return new Promise((resolve, reject) => {
    const iframe = document.createElement('iframe');
    // Không cho script trong nội dung chạy; allow-modals để gọi được print(), allow-same-origin để truy cập contentWindow.
    iframe.setAttribute('sandbox', 'allow-same-origin allow-modals');
    iframe.setAttribute('aria-hidden', 'true');
    iframe.setAttribute('title', 'Khung in');
    iframe.style.cssText = 'position:fixed;right:0;bottom:0;width:0;height:0;border:0;visibility:hidden';
    let removed = false;
    const remove = () => {
      if (removed) return;
      removed = true;
      // Firefox/Safari còn đọc iframe ngay sau afterprint -> đợi thêm 1 nhịp.
      setTimeout(() => iframe.remove(), 1000);
    };
    iframe.onload = async () => {
      const win = iframe.contentWindow;
      if (!win) {
        iframe.remove();
        reject(new Error('Không mở được khung in.'));
        return;
      }
      try {
        await win.document.fonts?.ready;
        // Ảnh (docx) phải tải xong mới in, không thì trang in thiếu ảnh.
        await Promise.all(
          Array.from(win.document.images).map((img) => (img.complete ? Promise.resolve() : new Promise((r) => ((img.onload = r), (img.onerror = r))))),
        );
      } catch {
        /* vẫn in */
      }
      win.addEventListener('afterprint', remove, { once: true });
      setTimeout(remove, 5 * 60_000);
      try {
        win.focus();
        win.print();
        resolve();
      } catch (e) {
        iframe.remove();
        reject(e);
      }
    };
    iframe.srcdoc = html;
    document.body.appendChild(iframe);
  });
}

/** Chỉ giữ link http(s)/mailto/neo trong nội dung DOCX đã render (chặn `javascript:` từ file độc hại). */
export function sanitizeRenderedDocx(root: HTMLElement) {
  root.querySelectorAll('script, iframe, object, embed, link[rel="import"]').forEach((el) => el.remove());
  root.querySelectorAll('*').forEach((el) => {
    for (const attr of Array.from(el.attributes)) {
      if (/^on/i.test(attr.name)) el.removeAttribute(attr.name);
    }
  });
  root.querySelectorAll('a[href]').forEach((a) => {
    const href = (a.getAttribute('href') ?? '').trim();
    if (/^(https?:|mailto:|#)/i.test(href)) {
      if (!href.startsWith('#')) {
        a.setAttribute('target', '_blank');
        a.setAttribute('rel', 'noopener noreferrer');
      }
    } else a.removeAttribute('href');
  });
}

/** Render DOCX vào `container` bằng docx-preview (tải khi cần). Trả về HTML đầy đủ (kèm CSS) để in. */
export async function renderDocx(bytes: Uint8Array, container: HTMLElement, styleContainer: HTMLElement): Promise<void> {
  const { renderAsync } = await import('docx-preview');
  container.innerHTML = '';
  styleContainer.innerHTML = '';
  await renderAsync(bytes, container, styleContainer, {
    className: 'azdocx',
    inWrapper: true,
    ignoreWidth: false,
    ignoreHeight: false,
    breakPages: true,
    ignoreLastRenderedPageBreak: true,
    renderHeaders: true,
    renderFooters: true,
    renderFootnotes: true,
    renderEndnotes: true,
    renderComments: false,
    useBase64URL: true,
    experimental: false,
  });
  sanitizeRenderedDocx(container);
}

/** Ghép HTML in từ vùng xem trước DOCX: bỏ nền xám/bóng của khung xem, mỗi "trang" docx là 1 trang in. */
export function docxPrintHtml(title: string, styleHtml: string, bodyHtml: string): string {
  const css = `@page{margin:0}
html,body{margin:0;padding:0;background:#fff}
.azdocx-wrapper{background:#fff!important;padding:0!important;display:block!important}
.azdocx-wrapper>section.azdocx{box-shadow:none!important;margin:0 auto!important;break-after:page}
.azdocx-wrapper>section.azdocx:last-child{break-after:auto}`;
  return `<!doctype html><html lang="vi"><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>${styleHtml}<style>${css}</style></head><body>${bodyHtml}</body></html>`;
}
