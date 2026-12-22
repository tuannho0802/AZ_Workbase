'use client';

import { useState } from 'react';
import { App, Radio, Space, Typography } from 'antd';
import { FilePicker, type PickedFile } from '../FilePicker';
import { JobBar } from '../JobBar';
import { PageRangeField } from '../PageRangeField';
import { PdfFileSummary } from '../PdfFileSummary';
import { usePdfInfo } from '../usePdfInfo';
import { makeZip, saveBlob, ZIP_MIME } from '@/lib/doc-tools/download';
import { baseName } from '@/lib/doc-tools/files';
import { parsePageRange } from '@/lib/doc-tools/page-range';
import { DocToolError, throwIfAborted } from '@/lib/doc-tools/errors';
import { canvasToBytes, closePdf, openPdf, releaseCanvas, renderPageToCanvas } from '@/lib/doc-tools/pdfjs';
import { useDocJob } from '@/lib/doc-tools/use-doc-job';

/** Quá nhiều trang ở 300 dpi dễ làm tràn bộ nhớ khi gom ZIP - giới hạn mỗi lần. */
const MAX_PAGES = 200;

export function PdfToImagesTool() {
  const { message } = App.useApp();
  const job = useDocJob();
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [format, setFormat] = useState<'png' | 'jpeg'>('jpeg');
  const [dpi, setDpi] = useState(150);
  const [range, setRange] = useState('');
  const file = files[0]?.file ?? null;
  const { info, error: infoError, loading } = usePdfInfo(file);
  const pageCount = info?.pageCount ?? null;
  const parsed = pageCount ? parsePageRange(range, pageCount) : null;

  const onFiles = (next: PickedFile[]) => {
    job.reset();
    setFiles(next);
  };

  const run = () => {
    if (!file || !pageCount) return;
    const stem = baseName(file.name);
    const ext = format === 'png' ? 'png' : 'jpg';
    void job
      .run(async ({ signal, setProgress }) => {
        const pr = parsePageRange(range, pageCount);
        if (!pr.ok) throw new DocToolError(pr.error);
        if (pr.pages.length > MAX_PAGES) throw new DocToolError(`Mỗi lần xuất tối đa ${MAX_PAGES} trang. Chọn bớt trang (vd 1-${MAX_PAGES}).`);
        setProgress({ label: 'Đang mở PDF (lần đầu cần tải bộ đọc PDF)', percent: null });
        const doc = await openPdf(new Uint8Array(await file.arrayBuffer()), file.name, signal);
        try {
          const out: { name: string; data: Uint8Array }[] = [];
          for (let k = 0; k < pr.pages.length; k++) {
            throwIfAborted(signal);
            setProgress({ label: `Đang xuất trang ${pr.pages[k] + 1} (${k + 1}/${pr.pages.length})`, percent: (k / pr.pages.length) * 100 });
            const canvas = await renderPageToCanvas(doc, pr.pages[k], dpi, signal);
            try {
              out.push({ name: `${stem}-trang-${pr.pages[k] + 1}.${ext}`, data: await canvasToBytes(canvas, format, 0.9) });
            } finally {
              releaseCanvas(canvas);
            }
          }
          return out;
        } finally {
          closePdf(doc);
        }
      })
      .then((r) => {
        if (!r.ok) return;
        if (r.value.length === 1) saveBlob(r.value[0].data, r.value[0].name, format === 'png' ? 'image/png' : 'image/jpeg');
        else saveBlob(makeZip(r.value), `${stem}-anh.zip`, ZIP_MIME);
        message.success(r.value.length === 1 ? 'Đã xuất ảnh.' : `Đã xuất ${r.value.length} ảnh (file ZIP).`);
      });
  };

  return (
    <Space orientation="vertical" style={{ width: '100%' }} size="large">
      <FilePicker accepts={['pdf']} multiple={false} files={files} onChange={onFiles} disabled={job.running} />
      {file && <PdfFileSummary loading={loading} pageCount={pageCount} error={infoError} />}
      {pageCount && (
        <>
          <Space wrap size="large">
            <Space orientation="vertical" size={4}>
              <Typography.Text strong>Định dạng</Typography.Text>
              <Radio.Group value={format} onChange={(e) => setFormat(e.target.value)} disabled={job.running}>
                <Radio value="jpeg">JPG (nhẹ)</Radio>
                <Radio value="png">PNG (nét, nặng hơn)</Radio>
              </Radio.Group>
            </Space>
            <Space orientation="vertical" size={4}>
              <Typography.Text strong>Độ nét</Typography.Text>
              <Radio.Group value={dpi} onChange={(e) => setDpi(e.target.value)} disabled={job.running}>
                <Radio value={96}>Xem nhanh</Radio>
                <Radio value={150}>Vừa</Radio>
                <Radio value={300}>In ấn</Radio>
              </Radio.Group>
            </Space>
          </Space>
          <PageRangeField label="Trang cần xuất" value={range} onChange={setRange} pageCount={pageCount} disabled={job.running} />
        </>
      )}
      <JobBar running={job.running} progress={job.progress} error={job.error} onRun={run} onCancel={job.cancel} runLabel="Xuất ảnh & tải về" disabled={!file || !pageCount || !parsed?.ok} />
    </Space>
  );
}
