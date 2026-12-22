'use client';

import dynamic from 'next/dynamic';
import type { ComponentType } from 'react';
import { Skeleton } from 'antd';
import type { DocToolId } from '@/lib/doc-tools/tools';

const loading = () => <Skeleton active paragraph={{ rows: 4 }} />;

/** Mỗi công cụ là 1 chunk riêng: chỉ tải mã của công cụ đang mở (thư viện nặng còn tải muộn hơn nữa, lúc bấm chạy). */
const TOOLS: Record<DocToolId, ComponentType> = {
  'gop-pdf': dynamic(() => import('./tools/MergePdfTool').then((m) => m.MergePdfTool), { ssr: false, loading }),
  'tach-pdf': dynamic(() => import('./tools/SplitPdfTool').then((m) => m.SplitPdfTool), { ssr: false, loading }),
  'xoay-xoa-trang': dynamic(() => import('./tools/RotateDeleteTool').then((m) => m.RotateDeleteTool), { ssr: false, loading }),
  'danh-so-trang': dynamic(() => import('./tools/PageNumbersTool').then((m) => m.PageNumbersTool), { ssr: false, loading }),
  'anh-sang-pdf': dynamic(() => import('./tools/ImagesToPdfTool').then((m) => m.ImagesToPdfTool), { ssr: false, loading }),
  'pdf-sang-anh': dynamic(() => import('./tools/PdfToImagesTool').then((m) => m.PdfToImagesTool), { ssr: false, loading }),
  'pdf-sang-word': dynamic(() => import('./tools/PdfToWordTool').then((m) => m.PdfToWordTool), { ssr: false, loading }),
  'word-sang-pdf': dynamic(() => import('./tools/WordToPdfTool').then((m) => m.WordToPdfTool), { ssr: false, loading }),
  'excel-sang-pdf': dynamic(() => import('./tools/ExcelToPdfTool').then((m) => m.ExcelToPdfTool), { ssr: false, loading }),
  ocr: dynamic(() => import('./tools/OcrTool').then((m) => m.OcrTool), { ssr: false, loading }),
  'thong-tin-pdf': dynamic(() => import('./tools/PdfInfoTool').then((m) => m.PdfInfoTool), { ssr: false, loading }),
};

export function ToolPanel({ id }: { id: DocToolId }) {
  const Tool = TOOLS[id];
  return <Tool />;
}
