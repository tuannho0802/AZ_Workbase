'use client';

import { useRef, useState } from 'react';
import { Alert, Button, Space, Typography } from 'antd';
import { PrinterOutlined } from '@ant-design/icons';
import { FilePicker, type PickedFile } from '../FilePicker';
import { JobBar } from '../JobBar';
import { PrintHowTo } from '../PrintHowTo';
import { baseName } from '@/lib/doc-tools/files';
import { DocToolError, throwIfAborted } from '@/lib/doc-tools/errors';
import { docxPrintHtml, printHtml, renderDocx } from '@/lib/doc-tools/print';
import { useDocJob } from '@/lib/doc-tools/use-doc-job';

export function WordToPdfTool() {
  const job = useDocJob();
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [renderedFor, setRenderedFor] = useState<File | null>(null);
  const previewRef = useRef<HTMLDivElement>(null);
  const styleRef = useRef<HTMLDivElement>(null);
  const file = files[0]?.file ?? null;
  const ready = !!file && renderedFor === file;

  const clearPreview = () => {
    if (previewRef.current) previewRef.current.innerHTML = '';
    if (styleRef.current) styleRef.current.innerHTML = '';
    setRenderedFor(null);
  };

  const onFiles = (next: PickedFile[]) => {
    job.reset();
    clearPreview();
    setFiles(next);
  };

  const preview = () => {
    if (!file) return;
    void job
      .run(async ({ signal, setProgress }) => {
        setProgress({ label: 'Đang dựng bản xem trước (lần đầu cần tải bộ đọc Word)', percent: null });
        const bytes = new Uint8Array(await file.arrayBuffer());
        throwIfAborted(signal);
        if (!previewRef.current || !styleRef.current) throw new DocToolError('Khung xem trước chưa sẵn sàng, thử lại.');
        try {
          await renderDocx(bytes, previewRef.current, styleRef.current);
        } catch (e) {
          if (e instanceof DocToolError) throw e;
          throw new DocToolError(`Không đọc được "${file.name}". File có thể bị hỏng hoặc có mật khẩu.`);
        }
        throwIfAborted(signal);
        return file;
      })
      .then((r) => {
        if (r.ok) setRenderedFor(r.value);
        else if (previewRef.current && renderedFor !== file) clearPreview();
      });
  };

  const print = () => {
    if (!file || !previewRef.current || !styleRef.current) return;
    void printHtml(docxPrintHtml(baseName(file.name), styleRef.current.innerHTML, previewRef.current.innerHTML)).catch(() =>
      job.setError('Trình duyệt chặn hộp thoại In. Thử lại, hoặc dùng trình duyệt khác (Chrome/Edge).'),
    );
  };

  return (
    <Space orientation="vertical" style={{ width: '100%' }} size="large">
      <FilePicker accepts={['docx']} multiple={false} files={files} onChange={onFiles} disabled={job.running} />
      <JobBar
        running={job.running}
        progress={job.progress}
        error={job.error}
        onRun={preview}
        onCancel={job.cancel}
        runLabel={ready ? 'Dựng lại bản xem trước' : 'Xem trước'}
        disabled={!file}
        extra={
          ready ? (
            <Button icon={<PrinterOutlined />} onClick={print}>
              Lưu thành PDF
            </Button>
          ) : null
        }
      />
      {ready && <PrintHowTo />}
      <div ref={styleRef} hidden />
      <div
        style={{ display: ready ? 'block' : 'none', maxHeight: '70vh', overflow: 'auto', border: '1px solid var(--ant-color-border, #d9d9d9)', borderRadius: 8 }}
        aria-label="Bản xem trước tài liệu Word"
      >
        <div ref={previewRef} />
      </div>
      {ready && (
        <Alert
          type="info"
          showIcon
          title={<Typography.Text>Kiểm tra bản xem trước trước khi lưu. Font không có trên máy bạn sẽ được thay bằng font gần giống.</Typography.Text>}
        />
      )}
    </Space>
  );
}
