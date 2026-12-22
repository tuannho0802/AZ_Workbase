import { describe, expect, it, vi, beforeEach } from 'vitest';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { App } from 'antd';
import { PDFDocument } from 'pdf-lib';
import { makePdf } from '@/lib/doc-tools/test-fixtures';

const saved = vi.hoisted(() => [] as { data: unknown; name: string }[]);
vi.mock('@/lib/doc-tools/download', async (orig) => ({
  ...(await orig<typeof import('@/lib/doc-tools/download')>()),
  saveBlob: (data: unknown, name: string) => saved.push({ data, name }),
}));

import { MergePdfTool } from './MergePdfTool';

const pdfFile = async (n: number, name: string) => new File([(await makePdf(n)) as BlobPart], name, { type: 'application/pdf' });

async function pick(files: File[]) {
  const input = document.querySelector('input[type="file"]') as HTMLInputElement;
  await act(async () => {
    fireEvent.change(input, { target: { files } });
  });
}

describe('Gộp PDF (luồng giao diện, xử lý thật bằng pdf-lib trên luồng chính)', () => {
  beforeEach(() => {
    saved.length = 0;
  });

  it('chọn 2 PDF -> sắp lại thứ tự -> gộp -> tải 1 file đủ trang, đúng thứ tự; file không hợp lệ bị loại kèm thông báo', async () => {
    render(
      <App>
        <MergePdfTool />
      </App>,
    );
    const run = () => screen.getByRole('button', { name: /Gộp & tải về/ });
    expect(run().hasAttribute('disabled')).toBe(true);
    await pick([await pdfFile(1, 'mot.pdf'), await pdfFile(2, 'hai.pdf'), new File(['abc'], 'gia.pdf')]);
    await waitFor(() => expect(screen.getByText('hai.pdf')).toBeTruthy());
    expect(await screen.findByText(/"gia\.pdf" bị hỏng hoặc không phải file PDF/)).toBeTruthy();
    // Đưa "hai.pdf" lên đầu
    fireEvent.click(screen.getByRole('button', { name: 'Đưa hai.pdf lên trên' }));
    // Bấm 2 lần liền: chỉ 1 lượt chạy
    fireEvent.click(run());
    fireEvent.click(run());
    await waitFor(() => expect(saved).toHaveLength(1));
    expect(saved[0].name).toBe('hai-da-gop.pdf');
    const doc = await PDFDocument.load(saved[0].data as Uint8Array);
    // hai.pdf (2 trang rộng 201, 202) rồi mot.pdf (1 trang rộng 201)
    expect(doc.getPages().map((p) => Math.round(p.getWidth()))).toEqual([201, 202, 201]);
  });
});
