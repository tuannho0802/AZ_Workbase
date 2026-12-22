import type { ImageInput, ImagePageOptions, MergeItem, MetadataEdit, PageNumberOptions, PdfInfo, PdfInput } from './pdf-ops';

/** Thông điệp giữa luồng chính và `pdf-ops.worker.ts`. Byte đi kèm được chuyển (transfer), không sao chép. */
export type PdfOpRequest =
  | { op: 'info'; input: PdfInput }
  | { op: 'merge'; items: MergeItem[]; imageOpts: ImagePageOptions }
  | { op: 'imagesToPdf'; images: ImageInput[]; imageOpts: ImagePageOptions }
  | { op: 'extract'; input: PdfInput; pages: number[] }
  | { op: 'splitEach'; input: PdfInput; pages: number[] }
  | { op: 'splitEvery'; input: PdfInput; size: number }
  | { op: 'rotate'; input: PdfInput; pages: number[]; angle: 90 | 180 | 270 }
  | { op: 'remove'; input: PdfInput; pages: number[] }
  | { op: 'pageNumbers'; input: PdfInput; opts: PageNumberOptions }
  | { op: 'metadata'; input: PdfInput; edit: MetadataEdit };

export type PdfOpResult = Uint8Array | PdfInfo | { page: number; bytes: Uint8Array }[] | { from: number; to: number; bytes: Uint8Array }[];

export type PdfWorkerMessage =
  | { type: 'progress'; done: number; total: number }
  | { type: 'result'; result: PdfOpResult }
  | { type: 'error'; userMessage?: string; message: string };
