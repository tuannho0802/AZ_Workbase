'use client';

import { useState } from 'react';
import { Alert, App, Radio, Space, Typography } from 'antd';
import { FilePicker, type PickedFile } from '../FilePicker';
import { JobBar } from '../JobBar';
import { PageRangeField } from '../PageRangeField';
import { PdfFileSummary } from '../PdfFileSummary';
import { usePdfInfo } from '../usePdfInfo';
import { DOCX_MIME, saveBlob, TXT_MIME, withBom } from '@/lib/doc-tools/download';
import { buildDocx, type DocxParagraph } from '@/lib/doc-tools/docx-writer';
import { baseName } from '@/lib/doc-tools/files';
import { parsePageRange } from '@/lib/doc-tools/page-range';
import { DocToolError } from '@/lib/doc-tools/errors';
import { closePdf, extractParagraphs, openPdf } from '@/lib/doc-tools/pdfjs';
import { useDocJob } from '@/lib/doc-tools/use-doc-job';

export function PdfToWordTool() {
  const { message } = App.useApp();
  const job = useDocJob();
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [output, setOutput] = useState<'docx' | 'txt'>('docx');
  const [range, setRange] = useState('');
  const [emptyPages, setEmptyPages] = useState<number[] | null>(null);
  const file = files[0]?.file ?? null;
  const { info, error: infoError, loading } = usePdfInfo(file);
  const pageCount = info?.pageCount ?? null;
  const parsed = pageCount ? parsePageRange(range, pageCount) : null;

  const onFiles = (next: PickedFile[]) => {
    job.reset();
    setEmptyPages(null);
    setFiles(next);
  };

  const run = () => {
    if (!file || !pageCount) return;
    setEmptyPages(null);
    void job
      .run(async ({ signal, setProgress }) => {
        const pr = parsePageRange(range, pageCount);
        if (!pr.ok) throw new DocToolError(pr.error);
        setProgress({ label: 'Đang mở PDF (lần đầu cần tải bộ đọc PDF)', percent: null });
        const doc = await openPdf(new Uint8Array(await file.arrayBuffer()), file.name, signal);
        try {
          return await extractParagraphs(doc, pr.pages, signal, (d, t) => setProgress({ label: `Đang đọc chữ trang ${d}/${t}`, percent: (d / t) * 100 }));
        } finally {
          closePdf(doc);
        }
      })
      .then((r) => {
        if (!r.ok) return;
        const empty = r.value.filter((p) => p.paragraphs.length === 0).map((p) => p.page);
        setEmptyPages(empty);
        if (empty.length === r.value.length) {
          job.setError('Không tìm thấy chữ nào - có thể đây là PDF scan (ảnh chụp). Hãy dùng công cụ "Nhận dạng chữ (OCR)".');
          return;
        }
        const stem = baseName(file.name);
        if (output === 'txt') {
          const text = r.value.map((p) => p.paragraphs.join('\n\n')).join('\n\n\f\n\n');
          saveBlob(withBom(text), `${stem}.txt`, TXT_MIME);
        } else {
          const paras: DocxParagraph[] = r.value.flatMap((p, i) => p.paragraphs.map((text, j) => ({ text, pageBreakBefore: i > 0 && j === 0 })));
          saveBlob(buildDocx(paras, stem), `${stem}.docx`, DOCX_MIME);
        }
        message.success('Đã lấy chữ xong, file đang tải về máy bạn.');
      });
  };

  return (
    <Space orientation="vertical" style={{ width: '100%' }} size="large">
      <FilePicker accepts={['pdf']} multiple={false} files={files} onChange={onFiles} disabled={job.running} />
      {file && <PdfFileSummary loading={loading} pageCount={pageCount} error={infoError} />}
      {pageCount && (
        <>
          <Space orientation="vertical" size={4}>
            <Typography.Text strong>Xuất ra</Typography.Text>
            <Radio.Group value={output} onChange={(e) => setOutput(e.target.value)} disabled={job.running}>
              <Radio value="docx">Word (.docx)</Radio>
              <Radio value="txt">Văn bản thuần (.txt)</Radio>
            </Radio.Group>
          </Space>
          <PageRangeField label="Trang cần lấy chữ" value={range} onChange={setRange} pageCount={pageCount} disabled={job.running} />
        </>
      )}
      <JobBar running={job.running} progress={job.progress} error={job.error} onRun={run} onCancel={job.cancel} runLabel="Lấy chữ & tải về" disabled={!file || !pageCount || !parsed?.ok} />
      {emptyPages && emptyPages.length > 0 && !job.error && (
        <Alert type="warning" showIcon title={`${emptyPages.length} trang không có lớp chữ (trang ${emptyPages.slice(0, 10).join(', ')}${emptyPages.length > 10 ? '…' : ''}) - nhiều khả năng là ảnh scan. Dùng công cụ OCR cho các trang này.`} />
      )}
    </Space>
  );
}
