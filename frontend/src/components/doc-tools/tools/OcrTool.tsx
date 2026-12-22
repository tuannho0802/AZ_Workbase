'use client';

import { useState } from 'react';
import { Alert, App, Button, Input, Radio, Space, Typography } from 'antd';
import { CopyOutlined, DownloadOutlined } from '@ant-design/icons';
import { FilePicker, type PickedFile } from '../FilePicker';
import { JobBar } from '../JobBar';
import { DOCX_MIME, saveBlob, TXT_MIME, withBom } from '@/lib/doc-tools/download';
import { buildDocx, type DocxParagraph } from '@/lib/doc-tools/docx-writer';
import { baseName, DEFAULT_LIMITS, MB } from '@/lib/doc-tools/files';
import { normalizeImage } from '@/lib/doc-tools/images';
import { DocToolError, throwIfAborted } from '@/lib/doc-tools/errors';
import { createOcrSession, OCR_LANG_LABEL, ocrTextToParagraphs, type OcrLang, type OcrSession } from '@/lib/doc-tools/ocr';
import type { PDFDocumentProxy } from 'pdfjs-dist';
import { closePdf, openPdf, releaseCanvas, renderPageToCanvas } from '@/lib/doc-tools/pdfjs';
import { useDocJob } from '@/lib/doc-tools/use-doc-job';

/** Mỗi trang OCR mất vài giây - giới hạn để 1 lượt không chạy quá lâu. */
export const OCR_MAX_PAGES = 30;
const OCR_LIMITS = { ...DEFAULT_LIMITS, maxFiles: OCR_MAX_PAGES, maxTotalSize: 100 * MB };

interface OcrPageResult {
  source: string;
  text: string;
}

export function OcrTool() {
  const { message } = App.useApp();
  const job = useDocJob();
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [lang, setLang] = useState<OcrLang>('vie');
  const [results, setResults] = useState<OcrPageResult[] | null>(null);
  const [text, setText] = useState('');

  const onFiles = (next: PickedFile[]) => {
    job.reset();
    setFiles(next);
  };

  const run = () => {
    void job
      .run(async ({ signal, setProgress }) => {
        // 1. Đếm tổng số trang (PDF) để báo tiến độ và chặn lượt quá dài.
        setProgress({ label: 'Đang chuẩn bị', percent: null });
        type Unit = { source: string; load: () => Promise<Blob | HTMLCanvasElement>; cleanup?: (x: Blob | HTMLCanvasElement) => void };
        const units: Unit[] = [];
        const pdfDocs: PDFDocumentProxy[] = [];
        let session: OcrSession | null = null;
        try {
          for (const f of files) {
            if (f.kind === 'image') {
              units.push({
                source: f.file.name,
                load: async () => {
                  const img = await normalizeImage(f.file);
                  return new Blob([img.bytes as BlobPart], { type: img.type === 'png' ? 'image/png' : 'image/jpeg' });
                },
              });
            } else {
              const doc = await openPdf(new Uint8Array(await f.file.arrayBuffer()), f.file.name, signal);
              pdfDocs.push(doc);
              for (let p = 0; p < doc.numPages; p++) {
                units.push({
                  source: `${f.file.name} - trang ${p + 1}`,
                  load: () => renderPageToCanvas(doc, p, 300, signal),
                  cleanup: (c) => c instanceof HTMLCanvasElement && releaseCanvas(c),
                });
              }
            }
            if (units.length > OCR_MAX_PAGES) throw new DocToolError(`Mỗi lượt nhận dạng tối đa ${OCR_MAX_PAGES} trang/ảnh (đang có hơn ${OCR_MAX_PAGES}). Tách PDF hoặc bớt ảnh rồi chạy nhiều lượt.`);
          }
          // 2. Khởi động Tesseract (lần đầu tải lõi + dữ liệu ngôn ngữ từ CDN).
          let current = 0;
          session = await createOcrSession(
            lang,
            (p) => setProgress({ label: units.length > 1 && p.label === 'Đang nhận dạng chữ' ? `${p.label} ${current + 1}/${units.length}` : p.label, percent: p.label === 'Đang nhận dạng chữ' ? ((current + p.progress) / units.length) * 100 : null }),
            signal,
          );
          const out: OcrPageResult[] = [];
          for (; current < units.length; current++) {
            throwIfAborted(signal);
            const u = units[current];
            const img = await u.load();
            try {
              out.push({ source: u.source, text: (await session.recognize(img, signal)).trim() });
            } finally {
              u.cleanup?.(img);
            }
          }
          return out;
        } finally {
          void session?.terminate();
          pdfDocs.forEach(closePdf);
        }
      })
      .then((r) => {
        if (!r.ok) return;
        setResults(r.value);
        const joined = r.value.length === 1 ? r.value[0].text : r.value.map((x) => `=== ${x.source} ===\n${x.text}`).join('\n\n');
        setText(joined);
        if (r.value.every((x) => !x.text)) message.warning('Không nhận dạng được chữ nào. Ảnh có thể quá mờ, quá nhỏ hoặc sai ngôn ngữ.');
        else message.success('Đã nhận dạng xong. Kiểm tra và sửa chữ sai trước khi dùng.');
      });
  };

  const stem = files[0] ? baseName(files[0].file.name) : 'ocr';

  const downloadDocx = () => {
    if (!results) return;
    // Văn bản trong ô (đã sửa tay) là nguồn chính; tách đoạn theo dòng trống.
    const paras: DocxParagraph[] = text
      .split(/\n(?==== )/)
      .flatMap((block, i) => {
        const m = /^=== (.+) ===\n?([\s\S]*)$/.exec(block);
        const body = m ? m[2] : block;
        const head: DocxParagraph[] = m ? [{ text: m[1], style: 'Heading2', pageBreakBefore: i > 0 }] : [];
        return [...head, ...ocrTextToParagraphs(body).map((t) => ({ text: t }))];
      });
    saveBlob(buildDocx(paras, stem), `${stem}-ocr.docx`, DOCX_MIME);
  };

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text);
      message.success('Đã chép vào bộ nhớ tạm.');
    } catch {
      message.error('Trình duyệt không cho chép tự động - hãy bôi đen rồi Ctrl+C.');
    }
  };

  return (
    <Space orientation="vertical" style={{ width: '100%' }} size="large">
      <FilePicker
        accepts={['image', 'pdf']}
        multiple
        files={files}
        onChange={onFiles}
        disabled={job.running}
        limits={OCR_LIMITS}
        hint={`Ảnh chụp/scan (JPG, PNG, WEBP, BMP) hoặc PDF scan. Tối đa ${OCR_MAX_PAGES} trang mỗi lượt.`}
      />
      <Space orientation="vertical" size={4}>
        <Typography.Text strong>Ngôn ngữ trong ảnh</Typography.Text>
        <Radio.Group value={lang} onChange={(e) => setLang(e.target.value)} disabled={job.running}>
          {(Object.keys(OCR_LANG_LABEL) as OcrLang[]).map((l) => (
            <Radio key={l} value={l}>
              {OCR_LANG_LABEL[l]}
            </Radio>
          ))}
        </Radio.Group>
      </Space>
      <JobBar running={job.running} progress={job.progress} error={job.error} onRun={run} onCancel={job.cancel} runLabel="Nhận dạng chữ" disabled={files.length === 0} disabledReason={files.length === 0 ? 'Chọn ảnh hoặc PDF scan.' : undefined} />
      {results && (
        <Space orientation="vertical" style={{ width: '100%' }}>
          <Alert type="info" showIcon title="Kết quả OCR luôn có thể sai vài chữ (nhất là dấu tiếng Việt, số). Sửa trực tiếp trong ô dưới rồi tải về." />
          <Input.TextArea value={text} onChange={(e) => setText(e.target.value)} autoSize={{ minRows: 8, maxRows: 24 }} aria-label="Văn bản nhận dạng được" />
          <Space wrap>
            <Button icon={<CopyOutlined />} onClick={copy} disabled={!text}>
              Chép
            </Button>
            <Button icon={<DownloadOutlined />} onClick={downloadDocx} disabled={!text}>
              Tải Word (.docx)
            </Button>
            <Button icon={<DownloadOutlined />} onClick={() => saveBlob(withBom(text), `${stem}-ocr.txt`, TXT_MIME)} disabled={!text}>
              Tải .txt
            </Button>
          </Space>
        </Space>
      )}
    </Space>
  );
}
