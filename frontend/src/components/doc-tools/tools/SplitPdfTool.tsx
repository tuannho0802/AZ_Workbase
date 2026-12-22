'use client';

import { useState } from 'react';
import { App, InputNumber, Radio, Space, Typography } from 'antd';
import { FilePicker, type PickedFile } from '../FilePicker';
import { JobBar } from '../JobBar';
import { PageRangeField } from '../PageRangeField';
import { PdfFileSummary } from '../PdfFileSummary';
import { usePdfInfo } from '../usePdfInfo';
import { makeZip, PDF_MIME, saveBlob, ZIP_MIME } from '@/lib/doc-tools/download';
import { baseName } from '@/lib/doc-tools/files';
import { parsePageRange } from '@/lib/doc-tools/page-range';
import { DocToolError } from '@/lib/doc-tools/errors';
import { pdfInputOf, pdfOps } from '@/lib/doc-tools/run-pdf-op';
import { useDocJob } from '@/lib/doc-tools/use-doc-job';

type Mode = 'extract' | 'each' | 'every';

export function SplitPdfTool() {
  const { message } = App.useApp();
  const job = useDocJob();
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [mode, setMode] = useState<Mode>('extract');
  const [range, setRange] = useState('');
  const [every, setEvery] = useState<number | null>(10);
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
    void job
      .run(async ({ signal, setProgress }) => {
        const input = await pdfInputOf(file);
        const onProgress = (d: number, t: number) => setProgress({ label: `Đang tách ${d}/${t}`, percent: (d / t) * 100 });
        if (mode === 'every') {
          if (!every || every < 1) throw new DocToolError('Nhập số trang mỗi phần (từ 1 trở lên).');
          const parts = await pdfOps.splitEvery(input, every, { signal, onProgress });
          if (parts.length === 1) return { bytes: parts[0].bytes, name: `${stem}-trang-${parts[0].from}-${parts[0].to}.pdf`, mime: PDF_MIME };
          return { bytes: makeZip(parts.map((p) => ({ name: `${stem}-trang-${p.from}-${p.to}.pdf`, data: p.bytes }))), name: `${stem}-da-tach.zip`, mime: ZIP_MIME };
        }
        const pr = parsePageRange(range, pageCount);
        if (!pr.ok) throw new DocToolError(pr.error);
        if (mode === 'extract') {
          setProgress({ label: 'Đang trích trang', percent: null });
          return { bytes: await pdfOps.extract(input, pr.pages, { signal }), name: `${stem}-trich.pdf`, mime: PDF_MIME };
        }
        const parts = await pdfOps.splitEach(input, pr.pages, { signal, onProgress });
        if (parts.length === 1) return { bytes: parts[0].bytes, name: `${stem}-trang-${parts[0].page}.pdf`, mime: PDF_MIME };
        return { bytes: makeZip(parts.map((p) => ({ name: `${stem}-trang-${p.page}.pdf`, data: p.bytes }))), name: `${stem}-tung-trang.zip`, mime: ZIP_MIME };
      })
      .then((r) => {
        if (!r.ok) return;
        saveBlob(r.value.bytes, r.value.name, r.value.mime);
        message.success(`Xong: ${r.value.name}`);
      });
  };

  const invalid = !file || !pageCount || (mode !== 'every' && (!parsed || !parsed.ok)) || (mode === 'every' && (!every || every < 1));

  return (
    <Space orientation="vertical" style={{ width: '100%' }} size="large">
      <FilePicker accepts={['pdf']} multiple={false} files={files} onChange={onFiles} disabled={job.running} />
      {file && <PdfFileSummary loading={loading} pageCount={pageCount} error={infoError} />}
      {pageCount && (
        <>
          <Radio.Group value={mode} onChange={(e) => setMode(e.target.value)} disabled={job.running}>
            <Space orientation="vertical">
              <Radio value="extract">Trích các trang chọn thành 1 file (gõ &quot;3,1,2&quot; để đổi thứ tự)</Radio>
              <Radio value="each">Mỗi trang chọn thành 1 file riêng (tải về file ZIP)</Radio>
              <Radio value="every">Chia đều mỗi phần N trang</Radio>
            </Space>
          </Radio.Group>
          {mode === 'every' ? (
            <Space>
              <Typography.Text>Số trang mỗi phần:</Typography.Text>
              <InputNumber min={1} max={pageCount} value={every} onChange={setEvery} disabled={job.running} aria-label="Số trang mỗi phần" />
              {every ? <Typography.Text type="secondary">→ {Math.ceil(pageCount / every)} file</Typography.Text> : null}
            </Space>
          ) : (
            <PageRangeField label="Trang cần lấy" value={range} onChange={setRange} pageCount={pageCount} disabled={job.running} />
          )}
        </>
      )}
      <JobBar running={job.running} progress={job.progress} error={job.error} onRun={run} onCancel={job.cancel} runLabel="Tách & tải về" disabled={invalid} />
    </Space>
  );
}
