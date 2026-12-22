'use client';

import { useEffect, useRef } from 'react';
import { App, Button, Flex, Space, Tooltip, Typography, Upload } from 'antd';
import { ArrowDownOutlined, ArrowUpOutlined, DeleteOutlined, FileImageOutlined, FilePdfOutlined, FileTextOutlined, InboxOutlined } from '@ant-design/icons';
import type { UploadFile } from 'antd';
import { acceptFor, checkFiles, DEFAULT_LIMITS, formatBytes, KIND_LABEL, type DocFileKind, type FileLimits } from '@/lib/doc-tools/files';

export interface PickedFile {
  /** Khoá ổn định cho danh sách (không dùng tên vì có thể trùng). */
  id: string;
  file: File;
  kind: DocFileKind;
}

let seq = 0;
const nextId = () => `f${Date.now().toString(36)}${(seq++).toString(36)}`;

const ICON: Record<DocFileKind, React.ReactNode> = {
  pdf: <FilePdfOutlined style={{ color: '#f5222d' }} />,
  image: <FileImageOutlined style={{ color: '#52c41a' }} />,
  docx: <FileTextOutlined style={{ color: '#1677ff' }} />,
  xlsx: <FileTextOutlined style={{ color: '#52c41a' }} />,
  csv: <FileTextOutlined style={{ color: '#52c41a' }} />,
};

/**
 * Ô chọn/kéo-thả file: chỉ đọc file trên máy (KHÔNG upload - antd Upload chỉ dùng làm giao diện, mọi file bị chặn
 * ở `beforeUpload`). Kiểm tra loại/dung lượng ngay khi chọn; sắp xếp lên/xuống khi có nhiều file.
 */
export function FilePicker({
  accepts,
  multiple,
  files,
  onChange,
  disabled,
  limits = DEFAULT_LIMITS,
  hint,
}: {
  accepts: readonly DocFileKind[];
  multiple: boolean;
  files: PickedFile[];
  onChange: (files: PickedFile[]) => void;
  disabled?: boolean;
  limits?: FileLimits;
  hint?: string;
}) {
  const { message } = App.useApp();
  // Kiểm tra file là bất đồng bộ: đọc danh sách MỚI NHẤT sau khi kiểm tra xong (người dùng có thể đã xoá/thêm giữa chừng).
  const filesRef = useRef(files);
  useEffect(() => {
    filesRef.current = files;
  }, [files]);

  const addFiles = async (incoming: File[]) => {
    const base = multiple ? filesRef.current : [];
    const effectiveLimits = multiple ? limits : { ...limits, maxFiles: 1 };
    const pick = multiple ? incoming : incoming.slice(0, 1);
    const { accepted, errors } = await checkFiles(pick, accepts, base.map((f) => f.file), effectiveLimits);
    errors.slice(0, 3).forEach((e) => message.error(e, 6));
    if (errors.length > 3) message.error(`… và ${errors.length - 3} file khác không hợp lệ.`, 6);
    if (!multiple && incoming.length > 1) message.info('Công cụ này xử lý 1 file mỗi lần - đã lấy file đầu tiên.');
    if (accepted.length === 0) return;
    const mapped = accepted.map((a) => ({ id: nextId(), file: a.file, kind: a.kind }));
    onChange(multiple ? [...filesRef.current, ...mapped] : mapped);
  };

  const beforeUpload = (file: UploadFile & File, list: (UploadFile & File)[]) => {
    // antd gọi beforeUpload cho TỪNG file của 1 lần chọn - gom lại xử lý 1 lần ở file đầu tiên.
    if (file === list[0]) void addFiles(list as File[]);
    return Upload.LIST_IGNORE;
  };

  const move = (index: number, delta: number) => {
    const next = [...files];
    const j = index + delta;
    if (j < 0 || j >= next.length) return;
    [next[index], next[j]] = [next[j], next[index]];
    onChange(next);
  };

  const remove = (id: string) => onChange(files.filter((f) => f.id !== id));
  const showDragger = multiple || files.length === 0;

  return (
    <Space orientation="vertical" style={{ width: '100%' }} size="middle">
      {showDragger && (
        <Upload.Dragger
          accept={acceptFor(accepts)}
          multiple={multiple}
          beforeUpload={beforeUpload}
          showUploadList={false}
          disabled={disabled}
          // Không bao giờ gửi đi: chặn customRequest phòng khi beforeUpload bị bỏ qua.
          customRequest={() => undefined}
        >
          <p className="ant-upload-drag-icon">
            <InboxOutlined />
          </p>
          <p className="ant-upload-text">Kéo thả {multiple ? 'các file' : 'file'} vào đây hoặc bấm để chọn</p>
          <p className="ant-upload-hint">
            {hint ?? `Nhận: ${accepts.map((k) => KIND_LABEL[k]).join(', ')}.`} Tối đa {formatBytes(limits.maxFileSize)} mỗi file
            {multiple ? `, ${limits.maxFiles} file, tổng ${formatBytes(limits.maxTotalSize)}` : ''}.
          </p>
        </Upload.Dragger>
      )}
      {files.length > 0 && (
        // Danh sách tự dựng (antd 6 đã deprecated `List`).
        <div role="list" aria-label="File đã chọn" style={{ border: '1px solid var(--ant-color-border, #d9d9d9)', borderRadius: 8 }}>
          {multiple && (
            <Flex justify="space-between" align="center" style={{ padding: '6px 12px', borderBottom: '1px solid var(--ant-color-border-secondary, #f0f0f0)' }}>
              <Typography.Text strong>
                {files.length} file · {formatBytes(files.reduce((s, f) => s + f.file.size, 0))}
              </Typography.Text>
              <Button size="small" type="link" danger onClick={() => onChange([])} disabled={disabled}>
                Xoá hết
              </Button>
            </Flex>
          )}
          {files.map((item, index) => (
            <Flex
              key={item.id}
              role="listitem"
              justify="space-between"
              align="center"
              gap={8}
              style={{ padding: '6px 12px', borderTop: index > 0 ? '1px solid var(--ant-color-border-secondary, #f0f0f0)' : undefined }}
            >
              <Space style={{ minWidth: 0 }}>
                {multiple && <Typography.Text type="secondary">{index + 1}.</Typography.Text>}
                {ICON[item.kind]}
                <Typography.Text ellipsis={{ tooltip: item.file.name }} style={{ maxWidth: 'min(52vw, 420px)' }}>
                  {item.file.name}
                </Typography.Text>
                <Typography.Text type="secondary">{formatBytes(item.file.size)}</Typography.Text>
              </Space>
              <Space size={0}>
                {multiple && files.length > 1 && (
                  <>
                    <Tooltip title="Lên trên">
                      <Button size="small" type="text" icon={<ArrowUpOutlined />} aria-label={`Đưa ${item.file.name} lên trên`} disabled={disabled || index === 0} onClick={() => move(index, -1)} />
                    </Tooltip>
                    <Tooltip title="Xuống dưới">
                      <Button size="small" type="text" icon={<ArrowDownOutlined />} aria-label={`Đưa ${item.file.name} xuống dưới`} disabled={disabled || index === files.length - 1} onClick={() => move(index, 1)} />
                    </Tooltip>
                  </>
                )}
                <Tooltip title={multiple ? 'Bỏ file này' : 'Chọn file khác'}>
                  <Button size="small" type="text" danger icon={<DeleteOutlined />} aria-label={`Bỏ ${item.file.name}`} disabled={disabled} onClick={() => remove(item.id)} />
                </Tooltip>
              </Space>
            </Flex>
          ))}
        </div>
      )}
    </Space>
  );
}
