'use client';

import { useState } from 'react';
import { App, Radio, Space, Typography } from 'antd';
import { FilePicker, type PickedFile } from '../FilePicker';
import { JobBar } from '../JobBar';
import { normalizeImage } from '@/lib/doc-tools/images';
import { PDF_MIME, saveBlob } from '@/lib/doc-tools/download';
import { baseName } from '@/lib/doc-tools/files';
import type { ImageInput, ImagePageSize } from '@/lib/doc-tools/pdf-ops';
import { pdfOps } from '@/lib/doc-tools/run-pdf-op';
import { useDocJob } from '@/lib/doc-tools/use-doc-job';
import { throwIfAborted } from '@/lib/doc-tools/errors';

export function ImagesToPdfTool() {
  const { message } = App.useApp();
  const job = useDocJob();
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [pageSize, setPageSize] = useState<ImagePageSize>('a4');
  const [margin, setMargin] = useState(24);

  const onFiles = (next: PickedFile[]) => {
    job.reset();
    setFiles(next);
  };

  const run = () =>
    job
      .run(async ({ signal, setProgress }) => {
        const images: ImageInput[] = [];
        for (let i = 0; i < files.length; i++) {
          throwIfAborted(signal);
          setProgress({ label: `Đang đọc ảnh ${i + 1}/${files.length}`, percent: (i / files.length) * 50 });
          images.push(await normalizeImage(files[i].file));
        }
        return pdfOps.imagesToPdf(images, { pageSize, margin }, {
          signal,
          onProgress: (d, t) => setProgress({ label: `Đang tạo trang ${d}/${t}`, percent: 50 + (d / t) * 50 }),
        });
      })
      .then((r) => {
        if (!r.ok) return;
        saveBlob(r.value, `${baseName(files[0].file.name)}.pdf`, PDF_MIME);
        message.success('Đã tạo PDF, file đang tải về máy bạn.');
      });

  return (
    <Space orientation="vertical" style={{ width: '100%' }} size="large">
      <FilePicker accepts={['image']} multiple files={files} onChange={onFiles} disabled={job.running} hint="Nhận ảnh JPG, PNG, WEBP, BMP. Mỗi ảnh là 1 trang, theo thứ tự trong danh sách." />
      <Space orientation="vertical" size={4}>
        <Typography.Text strong>Khổ trang</Typography.Text>
        <Radio.Group value={pageSize} onChange={(e) => setPageSize(e.target.value)} disabled={job.running}>
          <Radio value="a4">A4</Radio>
          <Radio value="letter">Letter</Radio>
          <Radio value="fit">Vừa khít ảnh</Radio>
        </Radio.Group>
        {pageSize !== 'fit' && (
          <Radio.Group value={margin} onChange={(e) => setMargin(e.target.value)} disabled={job.running}>
            <Radio value={0}>Không lề</Radio>
            <Radio value={24}>Lề nhỏ</Radio>
            <Radio value={56}>Lề lớn</Radio>
          </Radio.Group>
        )}
        <Typography.Text type="secondary">Ảnh ngang tự đặt trang ngang. Ảnh chụp điện thoại được xoay đúng chiều theo thông tin trong ảnh.</Typography.Text>
      </Space>
      <JobBar
        running={job.running}
        progress={job.progress}
        error={job.error}
        onRun={run}
        onCancel={job.cancel}
        runLabel="Tạo PDF & tải về"
        disabled={files.length === 0}
        disabledReason={files.length === 0 ? 'Chọn ít nhất 1 ảnh.' : undefined}
      />
    </Space>
  );
}
