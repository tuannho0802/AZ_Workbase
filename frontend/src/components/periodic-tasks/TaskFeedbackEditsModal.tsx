'use client';

import { Empty, Modal, Spin, Timeline, Typography, theme } from 'antd';
import dayjs from 'dayjs';
import { usePeriodicTaskFeedbackEdits } from '@/lib/hooks/usePeriodicTaskFeedbacks';

const { Text } = Typography;

/**
 * LỊCH SỬ SỬA của 1 feedback (quyền `periodic_tasks.feedback_history_view`): mỗi lần sửa hiện ai sửa, lúc nào,
 * nội dung TRƯỚC (đỏ, gạch) và SAU (xanh). Mới nhất ở trên cùng.
 */
export function TaskFeedbackEditsModal({ taskId, feedbackId, onClose }: { taskId: number; feedbackId: number; onClose: () => void }) {
    const { token } = theme.useToken();
    const { data, isLoading, isError } = usePeriodicTaskFeedbackEdits(taskId, feedbackId);

    const box = (bg: string, border: string): React.CSSProperties => ({
        background: bg,
        border: `1px solid ${border}`,
        borderRadius: token.borderRadius,
        padding: '6px 10px',
        whiteSpace: 'pre-wrap',
        wordBreak: 'break-word',
    });

    return (
        <Modal open onCancel={onClose} footer={null} width={600} title="Lịch sử sửa feedback" destroyOnHidden>
            <div style={{ maxHeight: '60vh', overflowY: 'auto', paddingTop: 4 }}>
                {isLoading ? (
                    <div style={{ textAlign: 'center', padding: 24 }}>
                        <Spin />
                    </div>
                ) : isError ? (
                    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Không tải được lịch sử sửa (có thể bạn không có quyền xem)" />
                ) : !data?.length ? (
                    <Empty image={Empty.PRESENTED_IMAGE_SIMPLE} description="Feedback này chưa được sửa" />
                ) : (
                    <Timeline
                        items={data.map((e, i) => ({
                            color: i === 0 ? 'blue' : 'gray',
                            content: (
                                <div>
                                    <div style={{ marginBottom: 6 }}>
                                        <Text strong>{e.editedBy.name}</Text>
                                        <Text type="secondary" style={{ fontSize: 12, marginInlineStart: 8 }}>
                                            sửa lúc {dayjs(e.editedAt).format('HH:mm:ss DD/MM/YYYY')}
                                        </Text>
                                    </div>
                                    <Text type="secondary" style={{ fontSize: 12 }}>Trước</Text>
                                    <div style={{ ...box(token.colorErrorBg, token.colorErrorBorder), textDecoration: 'line-through', color: token.colorTextSecondary }}>
                                        {e.oldContent}
                                    </div>
                                    <Text type="secondary" style={{ fontSize: 12, display: 'block', marginTop: 6 }}>Sau</Text>
                                    <div style={box(token.colorSuccessBg, token.colorSuccessBorder)}>{e.newContent}</div>
                                </div>
                            ),
                        }))}
                    />
                )}
            </div>
        </Modal>
    );
}
