'use client';

import { Typography } from 'antd';

/** Hướng dẫn 1 dòng cho bước "Lưu thành PDF" của hộp thoại In. */
export function PrintHowTo() {
  return (
    <Typography.Text type="secondary">
      Trong hộp thoại In, chọn máy in <b>&quot;Lưu thành PDF&quot;</b> (Chrome/Edge: <i>Save as PDF</i>, Windows: <i>Microsoft Print to PDF</i>, Mac: nút <i>PDF</i>) rồi bấm Lưu. Bỏ chọn
      &quot;Đầu trang và chân trang&quot; để không in thêm ngày giờ, đường dẫn.
    </Typography.Text>
  );
}
