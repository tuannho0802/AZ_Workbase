'use client';

import { useState } from 'react';
import { App, Radio, Space } from 'antd';
import { FilePicker, type PickedFile } from '../FilePicker';
import { JobBar } from '../JobBar';
import { PageRangeField } from '../PageRangeField';
import { PdfFileSummary } from '../PdfFileSummary';
import { usePdfInfo } from '../usePdfInfo';
import { PDF_MIME, saveBlob } from '@/lib/doc-tools/download';
import { baseName } from '@/lib/doc-tools/files';
import { parsePageRange } from '@/lib/doc-tools/page-range';
import { DocToolError } from '@/lib/doc-tools/errors';
import { pdfInputOf, pdfOps } from '@/lib/doc-tools/run-pdf-op';
import { useDocJob } from '@/lib/doc-tools/use-doc-job';

type Action = 'rotate90' | 'rotate180' | 'rotate270' | 'delete';

export function RotateDeleteTool() {
  const { message } = App.useApp();
  const job = useDocJob();
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [action, setAction] = useState<Action>('rotate90');
  const [range, setRange] = useState('');
  const file = files[0]?.file ?? null;
  const { info, error: infoError, loading } = usePdfInfo(file);
  const pageCount = info?.pageCount ?? null;
  const parsed = pageCount ? parsePageRange(range, pageCount) : null;
  const deletesAll = action === 'delete' && parsed?.ok && parsed.pages.length >= (pageCount ?? 0);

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
        setProgress({ label: action === 'delete' ? 'Đang xoá trang' : 'Đang xoay trang', percent: null });
        const input = await pdfInputOf(file);
        if (action === 'delete') return pdfOps.remove(input, pr.pages, { signal });
        return pdfOps.rotate(input, pr.pages, action === 'rotate90' ? 90 : action === 'rotate180' ? 180 : 270, { signal });
      })
      .then((r) => {
        if (!r.ok) return;
        const name = `${baseName(file.name)}-${action === 'delete' ? 'da-xoa-trang' : 'da-xoay'}.pdf`;
        saveBlob(r.value, name, PDF_MIME);
        message.success(`Xong: ${name}`);
      });
  };

  return (
    <Space orientation="vertical" style={{ width: '100%' }} size="large">
      <FilePicker accepts={['pdf']} multiple={false} files={files} onChange={onFiles} disabled={job.running} />
      {file && <PdfFileSummary loading={loading} pageCount={pageCount} error={infoError} />}
      {pageCount && (
        <>
          <Radio.Group value={action} onChange={(e) => setAction(e.target.value)} disabled={job.running} optionType="button">
            <Radio.Button value="rotate90">Xoay phải 90°</Radio.Button>
            <Radio.Button value="rotate270">Xoay trái 90°</Radio.Button>
            <Radio.Button value="rotate180">Xoay 180°</Radio.Button>
            <Radio.Button value="delete">Xoá trang</Radio.Button>
          </Radio.Group>
          <PageRangeField label={action === 'delete' ? 'Trang cần xoá' : 'Trang cần xoay'} value={range} onChange={setRange} pageCount={pageCount} disabled={job.running} placeholder={action === 'delete' ? 'Vd: 2, 5-6' : 'Vd: 1-3, 5 (để trống = tất cả)'} />
        </>
      )}
      <JobBar
        running={job.running}
        progress={job.progress}
        error={job.error}
        onRun={run}
        onCancel={job.cancel}
        runLabel={action === 'delete' ? 'Xoá & tải về' : 'Xoay & tải về'}
        disabled={!file || !pageCount || !parsed?.ok || !!deletesAll || (action === 'delete' && !range.trim())}
        disabledReason={deletesAll ? 'Không thể xoá hết mọi trang.' : action === 'delete' && pageCount && !range.trim() ? 'Gõ số trang cần xoá.' : undefined}
      />
    </Space>
  );
}
