'use client';

import { useState } from 'react';
import { App, Radio, Space, Typography } from 'antd';
import { FilePicker, type PickedFile } from '../FilePicker';
import { JobBar } from '../JobBar';
import { normalizeImage } from '@/lib/doc-tools/images';
import { PDF_MIME, saveBlob } from '@/lib/doc-tools/download';
import { baseName } from '@/lib/doc-tools/files';
import type { ImagePageSize, MergeItem } from '@/lib/doc-tools/pdf-ops';
import { pdfOps } from '@/lib/doc-tools/run-pdf-op';
import { useDocJob } from '@/lib/doc-tools/use-doc-job';
import { throwIfAborted } from '@/lib/doc-tools/errors';

export function MergePdfTool() {
  const { message } = App.useApp();
  const job = useDocJob();
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [pageSize, setPageSize] = useState<ImagePageSize>('a4');
  const hasImages = files.some((f) => f.kind === 'image');

  const onFiles = (next: PickedFile[]) => {
    job.reset();
    setFiles(next);
  };

  const run = () =>
    job
      .run(async ({ signal, setProgress }) => {
        const items: MergeItem[] = [];
        for (let i = 0; i < files.length; i++) {
          throwIfAborted(signal);
          setProgress({ label: `Đang đọc file ${i + 1}/${files.length}`, percent: (i / files.length) * 30 });
          const f = files[i];
          if (f.kind === 'pdf') items.push({ kind: 'pdf', name: f.file.name, bytes: new Uint8Array(await f.file.arrayBuffer()) });
          else items.push({ kind: 'image', ...(await normalizeImage(f.file)) });
        }
        const bytes = await pdfOps.merge(items, { pageSize, margin: 24 }, {
          signal,
          onProgress: (d, t) => setProgress({ label: `Đang ghép ${d}/${t}`, percent: 30 + (d / t) * 70 }),
        });
        return bytes;
      })
      .then((r) => {
        if (!r.ok) return;
        saveBlob(r.value, `${baseName(files[0].file.name)}-da-gop.pdf`, PDF_MIME);
        message.success('Đã gộp xong, file đang tải về máy bạn.');
      });

  return (
    <Space orientation="vertical" style={{ width: '100%' }} size="large">
      <FilePicker accepts={['pdf', 'image']} multiple files={files} onChange={onFiles} disabled={job.running} />
      {hasImages && (
        <Space orientation="vertical" size={4}>
          <Typography.Text strong>Trang chứa ảnh</Typography.Text>
          <Radio.Group value={pageSize} onChange={(e) => setPageSize(e.target.value)} disabled={job.running}>
            <Radio value="a4">Khổ A4 (căn giữa, có lề)</Radio>
            <Radio value="fit">Vừa khít kích thước ảnh</Radio>
          </Radio.Group>
        </Space>
      )}
      <JobBar
        running={job.running}
        progress={job.progress}
        error={job.error}
        onRun={run}
        onCancel={job.cancel}
        runLabel="Gộp & tải về"
        disabled={files.length < 2}
        disabledReason={files.length < 2 ? 'Chọn ít nhất 2 file.' : undefined}
      />
    </Space>
  );
}
