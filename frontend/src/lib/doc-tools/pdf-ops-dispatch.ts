import * as ops from './pdf-ops';
import type { OpContext } from './pdf-ops';
import type { PdfOpRequest, PdfOpResult } from './pdf-ops-protocol';

/** Chạy 1 yêu cầu - dùng chung cho Web Worker và luồng chính (dự phòng khi trình duyệt không tạo được worker). */
export function dispatchPdfOp(req: PdfOpRequest, ctx: OpContext): Promise<PdfOpResult> {
  switch (req.op) {
    case 'info':
      return ops.readPdfInfo(req.input);
    case 'merge':
      return ops.mergeItems(req.items, req.imageOpts, ctx);
    case 'imagesToPdf':
      return ops.imagesToPdf(req.images, req.imageOpts, ctx);
    case 'extract':
      return ops.extractPages(req.input, req.pages, ctx);
    case 'splitEach':
      return ops.splitEachPage(req.input, req.pages, ctx);
    case 'splitEvery':
      return ops.splitEvery(req.input, req.size, ctx);
    case 'rotate':
      return ops.rotatePages(req.input, req.pages, req.angle, ctx);
    case 'remove':
      return ops.removePages(req.input, req.pages, ctx);
    case 'pageNumbers':
      return ops.addPageNumbers(req.input, req.opts, ctx);
    case 'metadata':
      return ops.rewriteMetadata(req.input, req.edit, ctx);
  }
}
