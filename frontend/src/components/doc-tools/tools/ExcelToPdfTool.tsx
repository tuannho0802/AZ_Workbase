'use client';

import { useState } from 'react';
import { Alert, Button, Checkbox, InputNumber, Radio, Select, Space, Typography } from 'antd';
import { PrinterOutlined } from '@ant-design/icons';
import { FilePicker, type PickedFile } from '../FilePicker';
import { PrintHowTo } from '../PrintHowTo';
import { baseName } from '@/lib/doc-tools/files';
import { DocToolError } from '@/lib/doc-tools/errors';
import { printHtml, sheetsToHtml, type PaperOrientation } from '@/lib/doc-tools/print';
import { csvToSheet, readXlsx, type SheetData } from '@/lib/doc-tools/sheet';
import { useDocJob } from '@/lib/doc-tools/use-doc-job';

export function ExcelToPdfTool() {
  const job = useDocJob();
  const [files, setFiles] = useState<PickedFile[]>([]);
  const [sheets, setSheets] = useState<{ file: File; list: SheetData[] } | null>(null);
  const [selected, setSelected] = useState<string[]>([]);
  const [orientation, setOrientation] = useState<PaperOrientation>('landscape');
  const [repeatHeader, setRepeatHeader] = useState(true);
  const [gridlines, setGridlines] = useState(true);
  const [fontSize, setFontSize] = useState<number | null>(10);
  const file = files[0]?.file ?? null;
  const loaded = sheets && sheets.file === file ? sheets.list : null;

  const onFiles = (next: PickedFile[]) => {
    job.reset();
    setSheets(null);
    setSelected([]);
    setFiles(next);
    const f = next[0];
    if (!f) return;
    // Đọc ngay khi chọn file để liệt kê sheet (nhanh, không cần tải thêm gì).
    void job
      .run(async ({ setProgress }) => {
        setProgress({ label: 'Đang đọc bảng tính', percent: null });
        const bytes = new Uint8Array(await f.file.arrayBuffer());
        const list = f.kind === 'csv' ? [csvToSheet(baseName(f.file.name), bytes)] : readXlsx(bytes);
        if (list.every((s) => s.rows.length === 0)) throw new DocToolError('Bảng tính không có dữ liệu.');
        return list;
      })
      .then((r) => {
        if (!r.ok) return;
        setSheets({ file: f.file, list: r.value });
        setSelected(r.value.filter((s) => !s.hidden && s.rows.length > 0).map((s) => s.name).slice(0, 1));
      });
  };

  const print = () => {
    if (!file || !loaded) return;
    const chosen = loaded.filter((s) => selected.includes(s.name));
    if (chosen.length === 0) {
      job.setError('Chọn ít nhất 1 trang tính.');
      return;
    }
    job.setError(null);
    const html = sheetsToHtml(chosen, baseName(file.name), {
      orientation,
      repeatHeader,
      gridlines,
      fontSize: fontSize ?? 10,
      showSheetName: chosen.length > 1,
    });
    void printHtml(html).catch(() => job.setError('Trình duyệt chặn hộp thoại In. Thử lại, hoặc dùng Chrome/Edge.'));
  };

  const cellCount = loaded?.filter((s) => selected.includes(s.name)).reduce((n, s) => n + s.rows.length * (s.rows[0]?.length ?? 0), 0) ?? 0;

  return (
    <Space orientation="vertical" style={{ width: '100%' }} size="large">
      <FilePicker accepts={['xlsx', 'csv']} multiple={false} files={files} onChange={onFiles} disabled={job.running} />
      {loaded && (
        <>
          <Space orientation="vertical" size={4} style={{ width: '100%', maxWidth: 560 }}>
            <Typography.Text strong>Trang tính cần in</Typography.Text>
            <Select
              mode="multiple"
              value={selected}
              onChange={setSelected}
              aria-label="Trang tính cần in"
              options={loaded.map((s) => ({
                value: s.name,
                label: `${s.name}${s.hidden ? ' (ẩn)' : ''} · ${s.rows.length} dòng`,
                disabled: s.rows.length === 0,
              }))}
            />
          </Space>
          <Space wrap size="large">
            <Radio.Group value={orientation} onChange={(e) => setOrientation(e.target.value)}>
              <Radio value="landscape">Khổ ngang</Radio>
              <Radio value="portrait">Khổ dọc</Radio>
            </Radio.Group>
            <Checkbox checked={repeatHeader} onChange={(e) => setRepeatHeader(e.target.checked)}>
              Lặp dòng đầu mỗi trang
            </Checkbox>
            <Checkbox checked={gridlines} onChange={(e) => setGridlines(e.target.checked)}>
              Kẻ ô
            </Checkbox>
            <Space>
              <Typography.Text>Cỡ chữ</Typography.Text>
              <InputNumber min={6} max={16} value={fontSize} onChange={setFontSize} aria-label="Cỡ chữ" />
            </Space>
          </Space>
          {cellCount > 50_000 && <Typography.Text type="warning">Bảng lớn ({cellCount.toLocaleString('vi-VN')} ô) - hộp thoại In có thể mất vài giây mới hiện.</Typography.Text>}
          <Button type="primary" icon={<PrinterOutlined />} onClick={print} disabled={selected.length === 0}>
            Lưu thành PDF
          </Button>
          <PrintHowTo />
        </>
      )}
      {job.running && <Typography.Text type="secondary">Đang đọc bảng tính…</Typography.Text>}
      {job.error && <Alert type="error" showIcon title={job.error} />}
    </Space>
  );
}
