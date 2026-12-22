'use client';

import { useEffect, useState } from 'react';
import { isAbortError, toUserMessage } from '@/lib/doc-tools/errors';
import type { PdfInfo } from '@/lib/doc-tools/pdf-ops';
import { pdfInputOf, pdfOps } from '@/lib/doc-tools/run-pdf-op';

/** Đọc số trang + thông tin của PDF vừa chọn (trong worker). Đổi file giữa chừng -> huỷ lượt đọc cũ. */
export function usePdfInfo(file: File | null) {
  const [state, setState] = useState<{ file: File | null; info: PdfInfo | null; error: string | null; loading: boolean }>({
    file: null,
    info: null,
    error: null,
    loading: false,
  });
  if (state.file !== file) setState({ file, info: null, error: null, loading: !!file });

  useEffect(() => {
    if (!file) return;
    const controller = new AbortController();
    pdfInputOf(file)
      .then((input) => pdfOps.info(input, { signal: controller.signal }))
      .then((info) => !controller.signal.aborted && setState((s) => (s.file === file ? { ...s, info, loading: false } : s)))
      .catch((e) => {
        if (controller.signal.aborted || isAbortError(e)) return;
        setState((s) => (s.file === file ? { ...s, error: toUserMessage(e), loading: false } : s));
      });
    return () => controller.abort();
  }, [file]);

  return { info: state.file === file ? state.info : null, error: state.file === file ? state.error : null, loading: state.file === file ? state.loading : !!file };
}
