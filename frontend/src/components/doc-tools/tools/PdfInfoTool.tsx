'use client';

import { useState } from 'react';
import { App, Descriptions, Form, Input, Space, Typography } from 'antd';
import { FilePicker, type PickedFile } from '../FilePicker';
import { JobBar } from '../JobBar';
import { PdfFileSummary } from '../PdfFileSummary';
import { usePdfInfo } from '../usePdfInfo';
import { PDF_MIME, saveBlob } from '@/lib/doc-tools/download';
import { baseName } from '@/lib/doc-tools/files';
import type { MetadataEdit, PdfInfo } from '@/lib/doc-tools/pdf-ops';
import { pdfInputOf, pdfOps } from '@/lib/doc-tools/run-pdf-op';
import { useDocJob } from '@/lib/doc-tools/use-doc-job';

const fmtDate = (iso?: string) => (iso ? new Date(iso).toLocaleString('vi-VN') : '—');

const EMPTY: MetadataEdit = { title: '', author: '', subject: '', keywords: '' };

export function PdfInfoTool() {
  const { message } = App.useApp();
  const job = useDocJob();
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [edit, setEdit] = useState<MetadataEdit>(EMPTY);
  const [editFor, setEditFor] = useState<PdfInfo | null>(null);
  const file = files[0]?.file ?? null;
  const { info, error: infoError, loading } = usePdfInfo(file);
  // Đổi file -> điền lại ô sửa theo thông tin file mới (chỉ tiêu đề; tác giả/từ khoá để trống = xoá).
  if (info && editFor !== info) {
    setEditFor(info);
    setEdit({ title: info.title ?? '', author: '', subject: '', keywords: '' });
  }

  const onFiles = (next: PickedFile[]) => {
    job.reset();
    setFiles(next);
  };

  const run = () => {
    if (!file) return;
    void job
      .run(async ({ signal, setProgress }) => {
        setProgress({ label: 'Đang ghi lại PDF', percent: null });
        return pdfOps.metadata(await pdfInputOf(file), edit, { signal });
      })
      .then((r) => {
        if (!r.ok) return;
        saveBlob(r.value, `${baseName(file.name)}-sach.pdf`, PDF_MIME);
        message.success('Đã xoá thông tin ẩn, file mới đang tải về máy bạn.');
      });
  };

  return (
    <Space orientation="vertical" style={{ width: '100%' }} size="large">
      <FilePicker accepts={['pdf']} multiple={false} files={files} onChange={onFiles} disabled={job.running} />
      {file && <PdfFileSummary loading={loading} pageCount={info?.pageCount ?? null} error={infoError} />}
      {info && (
        <>
          <Descriptions size="small" bordered column={1} title="Thông tin đang có trong file">
            <Descriptions.Item label="Tiêu đề">{info.title || '—'}</Descriptions.Item>
            <Descriptions.Item label="Tác giả">{info.author || '—'}</Descriptions.Item>
            <Descriptions.Item label="Chủ đề">{info.subject || '—'}</Descriptions.Item>
            <Descriptions.Item label="Từ khoá">{info.keywords || '—'}</Descriptions.Item>
            <Descriptions.Item label="Phần mềm tạo">{[info.creator, info.producer].filter(Boolean).join(' · ') || '—'}</Descriptions.Item>
            <Descriptions.Item label="Ngày tạo / sửa">
              {fmtDate(info.creationDate)} / {fmtDate(info.modificationDate)}
            </Descriptions.Item>
            <Descriptions.Item label="Khối XMP">{info.hasXmpMetadata ? 'Có (sẽ bị xoá)' : 'Không'}</Descriptions.Item>
          </Descriptions>
          <div>
            <Typography.Text strong>Thông tin giữ lại trong file mới</Typography.Text>
            <Typography.Paragraph type="secondary" style={{ marginBottom: 8 }}>
              Ô để trống sẽ bị xoá. Phần mềm tạo, ngày giờ và khối XMP luôn bị xoá. Nội dung trang giữ nguyên.
            </Typography.Paragraph>
            <Form layout="vertical" style={{ maxWidth: 520 }} disabled={job.running}>
              <Form.Item label="Tiêu đề" style={{ marginBottom: 8 }}>
                <Input value={edit.title} maxLength={300} onChange={(e) => setEdit({ ...edit, title: e.target.value })} />
              </Form.Item>
              <Form.Item label="Tác giả" style={{ marginBottom: 8 }}>
                <Input value={edit.author} maxLength={200} onChange={(e) => setEdit({ ...edit, author: e.target.value })} />
              </Form.Item>
              <Form.Item label="Chủ đề" style={{ marginBottom: 8 }}>
                <Input value={edit.subject} maxLength={300} onChange={(e) => setEdit({ ...edit, subject: e.target.value })} />
              </Form.Item>
              <Form.Item label="Từ khoá (cách nhau bằng dấu phẩy)" style={{ marginBottom: 0 }}>
                <Input value={edit.keywords} maxLength={500} onChange={(e) => setEdit({ ...edit, keywords: e.target.value })} />
              </Form.Item>
            </Form>
          </div>
        </>
      )}
      <JobBar running={job.running} progress={job.progress} error={job.error} onRun={run} onCancel={job.cancel} runLabel="Xoá thông tin ẩn & tải về" disabled={!info} />
    </Space>
  );
}
