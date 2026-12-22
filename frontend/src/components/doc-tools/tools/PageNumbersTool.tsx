'use client';

import { useState } from 'react';
import { App, InputNumber, Select, Space, Typography } from 'antd';
import { FilePicker, type PickedFile } from '../FilePicker';
import { JobBar } from '../JobBar';
import { PageRangeField } from '../PageRangeField';
import { PdfFileSummary } from '../PdfFileSummary';
import { usePdfInfo } from '../usePdfInfo';
import { PDF_MIME, saveBlob } from '@/lib/doc-tools/download';
import { baseName } from '@/lib/doc-tools/files';
import { parsePageRange } from '@/lib/doc-tools/page-range';
import { DocToolError } from '@/lib/doc-tools/errors';
import type { NumberFormat, NumberPosition } from '@/lib/doc-tools/pdf-ops';
import { pdfInputOf, pdfOps } from '@/lib/doc-tools/run-pdf-op';
import { useDocJob } from '@/lib/doc-tools/use-doc-job';

const POSITIONS: { value: NumberPosition; label: string }[] = [
  { value: 'bottom-center', label: 'Dưới, giữa' },
  { value: 'bottom-right', label: 'Dưới, phải' },
  { value: 'bottom-left', label: 'Dưới, trái' },
  { value: 'top-center', label: 'Trên, giữa' },
  { value: 'top-right', label: 'Trên, phải' },
];

const FORMATS: { value: NumberFormat; label: string }[] = [
  { value: 'n', label: '1' },
  { value: 'n/total', label: '1 / 10' },
  { value: 'Trang n', label: 'Trang 1' },
  { value: 'Trang n/total', label: 'Trang 1 / 10' },
];

export function PageNumbersTool() {
  const { message } = App.useApp();
  const job = useDocJob();
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [position, setPosition] = useState<NumberPosition>('bottom-center');
  const [format, setFormat] = useState<NumberFormat>('n/total');
  const [startAt, setStartAt] = useState<number | null>(1);
  const [fontSize, setFontSize] = useState<number | null>(10);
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
    void job
      .run(async ({ signal, setProgress }) => {
        const pr = parsePageRange(range, pageCount);
        if (!pr.ok) throw new DocToolError(pr.error);
        setProgress({ label: 'Đang đánh số trang', percent: null });
        return pdfOps.pageNumbers(await pdfInputOf(file), { position, format, startAt: startAt ?? 1, fontSize: fontSize ?? 10, pages: pr.pages }, { signal });
      })
      .then((r) => {
        if (!r.ok) return;
        saveBlob(r.value, `${baseName(file.name)}-danh-so.pdf`, PDF_MIME);
        message.success('Đã đánh số trang, file đang tải về máy bạn.');
      });
  };

  return (
    <Space orientation="vertical" style={{ width: '100%' }} size="large">
      <FilePicker accepts={['pdf']} multiple={false} files={files} onChange={onFiles} disabled={job.running} />
      {file && <PdfFileSummary loading={loading} pageCount={pageCount} error={infoError} />}
      {pageCount && (
        <Space wrap size="large" align="start">
          <Space orientation="vertical" size={4}>
            <Typography.Text strong>Vị trí</Typography.Text>
            <Select value={position} onChange={setPosition} options={POSITIONS} style={{ width: 160 }} disabled={job.running} aria-label="Vị trí số trang" />
          </Space>
          <Space orientation="vertical" size={4}>
            <Typography.Text strong>Kiểu</Typography.Text>
            <Select value={format} onChange={setFormat} options={FORMATS} style={{ width: 160 }} disabled={job.running} aria-label="Kiểu số trang" />
          </Space>
          <Space orientation="vertical" size={4}>
            <Typography.Text strong>Bắt đầu từ số</Typography.Text>
            <InputNumber min={0} max={100000} value={startAt} onChange={setStartAt} disabled={job.running} aria-label="Bắt đầu từ số" />
          </Space>
          <Space orientation="vertical" size={4}>
            <Typography.Text strong>Cỡ chữ</Typography.Text>
            <InputNumber min={6} max={36} value={fontSize} onChange={setFontSize} disabled={job.running} aria-label="Cỡ chữ" />
          </Space>
        </Space>
      )}
      {pageCount && <PageRangeField label="Đánh số các trang" value={range} onChange={setRange} pageCount={pageCount} disabled={job.running} placeholder="Vd: 2- (bỏ trang bìa). Để trống = tất cả" />}
      <JobBar running={job.running} progress={job.progress} error={job.error} onRun={run} onCancel={job.cancel} runLabel="Đánh số & tải về" disabled={!file || !pageCount || !parsed?.ok} />
    </Space>
  );
}
