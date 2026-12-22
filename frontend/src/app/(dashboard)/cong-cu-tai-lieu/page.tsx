'use client';

import { Suspense, useEffect } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { Alert, Button, Card, Space, Tag, Typography } from 'antd';
import { ArrowLeftOutlined, SafetyCertificateOutlined } from '@ant-design/icons';
import { PageHeader } from '@/components/common/PageHeader';
import { ToolGrid } from '@/components/doc-tools/ToolGrid';
import { ToolPanel } from '@/components/doc-tools/ToolPanel';
import { useMyPermissions } from '@/lib/hooks/useMyPermissions';
import { useAuthStore } from '@/lib/stores/auth.store';
import { DOC_TOOLS_PATH, DOC_TOOLS_PERMISSION, findTool, type DocToolId } from '@/lib/doc-tools/tools';

/**
 * Công cụ tài liệu: gộp/tách/xoay PDF, chuyển PDF <-> ảnh/Word, Word/Excel -> PDF, OCR, xoá thông tin ẩn.
 * MỌI xử lý chạy trên trình duyệt của người dùng: file không gửi lên server, không lưu database.
 * Quyền `document_tools.use` (mặc định mọi role - migration SeedDocumentToolsPermission). Không có API BE nào để
 * chặn nên đây là gate thuần FE (giống `periodic_task_statuses.view`): Admin tắt quyền -> ẩn menu + chặn mở bằng URL.
 */
function DocToolsPageContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const user = useAuthStore((s) => s.user);
  const { can, isLoading: permLoading } = useMyPermissions();
  const canUse = can(DOC_TOOLS_PERMISSION);
  const tool = findTool(searchParams.get('tool'));

  useEffect(() => {
    if (!permLoading && user && !canUse) router.replace('/');
  }, [permLoading, user, canUse, router]);

  if (!canUse) return null;

  const open = (id: DocToolId) => router.push(`${DOC_TOOLS_PATH}?tool=${id}`, { scroll: true });
  const back = () => router.push(DOC_TOOLS_PATH);

  return (
    <div>
      <PageHeader
        title={tool ? tool.title : 'Công cụ tài liệu'}
        description={tool ? tool.description : 'Gộp, tách, chuyển đổi PDF/Word/Excel/ảnh và nhận dạng chữ - xử lý ngay trên máy bạn.'}
        extra={
          tool ? (
            <Button icon={<ArrowLeftOutlined />} onClick={back}>
              Tất cả công cụ
            </Button>
          ) : undefined
        }
      />
      <Alert
        type="success"
        showIcon
        icon={<SafetyCertificateOutlined />}
        style={{ marginBottom: 16 }}
        title="File của bạn không rời khỏi máy"
        description="Mọi thao tác chạy trong trình duyệt trên máy bạn. File không được tải lên AZ Workbase, không lưu vào hệ thống; kết quả tải thẳng về máy. Đóng trang là dữ liệu biến mất."
      />
      {tool ? (
        <Card>
          <Space orientation="vertical" style={{ width: '100%' }} size="middle">
            {(tool.beta || tool.note || tool.downloadHint) && (
              <Space orientation="vertical" size={4}>
                {tool.beta && <Tag color="orange">Thử nghiệm</Tag>}
                {tool.note && <Typography.Text type="secondary">{tool.note}</Typography.Text>}
                {tool.downloadHint && <Typography.Text type="secondary">{tool.downloadHint}</Typography.Text>}
              </Space>
            )}
            {/* key: đổi công cụ -> dựng lại từ đầu (huỷ việc đang chạy của công cụ cũ qua unmount). */}
            <ToolPanel key={tool.id} id={tool.id} />
          </Space>
        </Card>
      ) : (
        <ToolGrid onOpen={open} />
      )}
    </div>
  );
}

export default function DocToolsPage() {
  return (
    <Suspense fallback={null}>
      <DocToolsPageContent />
    </Suspense>
  );
}
