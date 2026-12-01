import { App, Button, Space } from 'antd';
import { getTickPrompt, isCompletedStatus, type NextStatusCode } from '@/lib/utils/checklistTickGuard';

export interface TickGuardTask {
    id: number;
    title: string;
    status?: { code: string; isDoneState?: boolean } | null;
}

/**
 * ⚠️ FIX BUG UI (modal "Bạn đang làm Task này?" hiện lại sau khi đã Xác nhận): `task` mà nơi gọi truyền vào thường là
 * BẢN CHỤP (state `checklistTask`/`checklistingTask` giữ nguyên object lúc bấm mở Modal, hoặc row list chưa refetch xong)
 * nên `task.status.code` vẫn là `not_started` dù BE đã ép `in_progress` -> tick mục tiếp theo lại hỏi, phải F5.
 * Ghi nhớ CẤP MODULE (dùng chung Drawer hiệu suất, Modal checklist, trang Công việc): sau khi tick THÀNH CÔNG kèm
 * `nextStatusCode`, coi Task đã sang status mới cho tới khi props phản ánh status khác `from` (server đã bắt kịp)
 * hoặc quá TTL - lúc đó dùng lại status từ props.
 */
const STATUS_OVERRIDE_TTL_MS = 10 * 60 * 1000;
const statusOverrides = new Map<number, { from: string | null; to: string; at: number }>();

export function markTaskStatusAfterTick(task: TickGuardTask, nextStatusCode: NextStatusCode | undefined) {
    if (!nextStatusCode) return;
    keepDoneAcks.delete(task.id);
    statusOverrides.set(task.id, { from: task.status?.code ?? null, to: nextStatusCode, at: Date.now() });
}

/** Status hiệu lực của Task (ưu tiên kết quả tick đã xác nhận nếu props còn cũ). */
export function getEffectiveStatusCode(task: TickGuardTask): string | undefined {
    const o = statusOverrides.get(task.id);
    const code = task.status?.code;
    if (!o) return code;
    if (Date.now() - o.at > STATUS_OVERRIDE_TTL_MS || (code ?? null) !== o.from) {
        statusOverrides.delete(task.id); // props đã mới (hoặc hết hạn) -> tin props
        return code;
    }
    return o.to;
}

/** Test-only: dọn map giữa các test. */
export function __resetStatusOverrides() {
    statusOverrides.clear();
    keepDoneAcks.clear();
}

/**
 * Người dùng đã trả lời "Vẫn đã hoàn thành" (thêm / bỏ tick checklist trên Task đã xong) -> KHÔNG hỏi lại cho cùng
 * Task + cùng status (tránh thêm item thứ 2, thứ 3... lại hiện Modal). Status đổi (hoặc quá TTL) -> hỏi lại bình thường.
 */
const keepDoneAcks = new Map<number, { code: string | undefined; at: number }>();

function hasKeepDoneAck(task: TickGuardTask, effectiveCode: string | undefined): boolean {
    const a = keepDoneAcks.get(task.id);
    if (!a) return false;
    if (Date.now() - a.at > STATUS_OVERRIDE_TTL_MS || a.code !== effectiveCode) {
        keepDoneAcks.delete(task.id);
        return false;
    }
    return true;
}

function ackKeepDone(task: TickGuardTask) {
    keepDoneAcks.set(task.id, { code: getEffectiveStatusCode(task), at: Date.now() });
}

/** Ghi nhớ Task đã được mở lại (reopen -> BE đổi `in_progress`) để lần thêm/bỏ tick tiếp theo không hỏi lại. */
export function markTaskReopened(task: TickGuardTask) {
    keepDoneAcks.delete(task.id);
    markTaskStatusAfterTick(task, 'in_progress');
}

/** Task (theo status HIỆU LỰC, tính cả kết quả tick vừa xác nhận) đang ở trạng thái đã hoàn thành? */
function isEffectivelyCompleted(task: TickGuardTask): boolean {
    const effective = getEffectiveStatusCode(task);
    return isCompletedStatus(effective === task.status?.code ? task.status : { code: effective });
}

/** Ý định đi kèm lần tick/bỏ tick: `nextStatusCode` (tick) hoặc `reopen` (bỏ tick trên Task đã xong). */
export interface TickIntent {
    reopen?: boolean;
}

/**
 * useChecklistTickGuard - hỏi xác nhận khi tick/thêm checklist để User không quên đổi trạng thái Task.
 * BE là nơi ÉP đổi status (trong CHÍNH request tick/thêm) - FE chỉ hỏi và truyền ý định, KHÔNG gọi PATCH thứ 2:
 *  - Tick trên Task To-do: "Bạn đang làm Task này?" Có => tick (BE ép in_progress); Không => KHÔNG tick.
 *  - Tick mục CUỐI: "Task này đã xong?" "Có, đã xong" => tick + `completed` (Hoàn thành); "Đã xong, cần Review trước"
 *    => tick + `in_review` (Xem xét); Không => KHÔNG tick.
 *  - Thêm checklist vào Task ĐÃ HOÀN THÀNH: "Đã hoàn thành chưa?" "Chưa hoàn thành, cần làm tiếp" => thêm + `reopen`
 *    (BE đổi in_progress + kéo period_end tới hôm nay nếu kỳ đã qua); "Vẫn đã hoàn thành" => chỉ thêm.
 *  - BỎ TICK trên Task ĐÃ HOÀN THÀNH: "Task này chưa hoàn thành?" "Chưa xong, cần làm tiếp" => bỏ tick + `reopen`;
 *    "Vẫn đã hoàn thành" => chỉ bỏ tick; "Huỷ" => giữ nguyên.
 *  - Sau khi đã trả lời (đổi status hoặc "Vẫn đã hoàn thành"), các lần thêm/tick tiếp theo của CÙNG Task dùng status
 *    hiệu lực mới (kể cả khi props chưa refetch) -> không hỏi lặp.
 * Dùng chung cho `TaskChecklistInline` (Drawer) và `TaskChecklistModal`.
 */
export function useChecklistTickGuard() {
    const { modal } = App.useApp();

    const guardTick = (
        task: TickGuardTask,
        params: { isTicking: boolean; remainingUndone: number },
        doTick: (nextStatusCode?: NextStatusCode, intent?: TickIntent) => void,
    ) => {
        // BỎ TICK trên Task ĐÃ HOÀN THÀNH (Hoàn thành / Xem xét): Task còn việc chưa xong -> hỏi có mở lại không.
        if (!params.isTicking && isEffectivelyCompleted(task) && !hasKeepDoneAck(task, getEffectiveStatusCode(task))) {
            const ref = modal.confirm({
                title: 'Task này chưa hoàn thành?',
                content: `Task "${task.title}" đang ở trạng thái đã hoàn thành. Bạn vừa bỏ tick 1 checklist - Task cần làm tiếp không? Chọn "Chưa xong, cần làm tiếp" để bỏ tick và chuyển Task về Đang làm; "Vẫn đã hoàn thành" để chỉ bỏ tick; "Huỷ" thì checklist giữ nguyên.`,
                width: 520,
                footer: () => (
                    <Space wrap style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 16 }}>
                        <Button onClick={() => ref.destroy()}>Huỷ</Button>
                        <Button
                            onClick={() => {
                                ref.destroy();
                                ackKeepDone(task);
                                doTick(undefined);
                            }}
                        >
                            Vẫn đã hoàn thành
                        </Button>
                        <Button
                            type="primary"
                            onClick={() => {
                                ref.destroy();
                                doTick(undefined, { reopen: true });
                            }}
                        >
                            Chưa xong, cần làm tiếp
                        </Button>
                    </Space>
                ),
            });
            return;
        }
        const prompt = getTickPrompt({ statusCode: getEffectiveStatusCode(task), ...params });
        if (!prompt) {
            doTick();
            return;
        }
        if (prompt.kind === 'finish') {
            // 3 lựa chọn: Không (không tick) | Đã xong, cần Review trước (in_review) | Có, đã xong (Hoàn thành).
            const ref = modal.confirm({
                title: 'Task này của bạn đã xong?',
                content: `Bạn vừa hoàn thành checklist cuối cùng của Task "${task.title}". Chọn "Có, đã xong" để tick và chuyển Task sang Hoàn thành; "Đã xong, cần Review trước" để tick và chuyển sang Xem xét; chọn "Không" thì checklist cuối cùng sẽ KHÔNG được tick.`,
                width: 520,
                footer: () => (
                    <Space wrap style={{ display: 'flex', justifyContent: 'flex-end', marginTop: 16 }}>
                        <Button onClick={() => ref.destroy()}>Không</Button>
                        <Button
                            onClick={() => {
                                ref.destroy();
                                doTick(prompt.reviewStatusCode);
                            }}
                        >
                            Đã xong, cần Review trước
                        </Button>
                        <Button
                            type="primary"
                            onClick={() => {
                                ref.destroy();
                                doTick(prompt.nextStatusCode);
                            }}
                        >
                            Có, đã xong
                        </Button>
                    </Space>
                ),
            });
            return;
        }
        modal.confirm({
            title: 'Bạn đang làm Task này?',
            content: `Task "${task.title}" đang ở trạng thái To-do. Chọn "Có, đang làm Task" để tick và tự chuyển Task sang Đang làm; chọn "Không, chưa làm Task" thì checklist sẽ KHÔNG được tick.`,
            okText: 'Có, đang làm Task',
            cancelText: 'Không, chưa làm Task',
            onOk: () => doTick(prompt.nextStatusCode),
        });
    };

    /** Thêm checklist mới: Task đã hoàn thành thì hỏi lại; Task khác -> thêm luôn. `doAdd(reopen)` do nơi gọi cung cấp. */
    const guardAdd = (task: TickGuardTask, doAdd: (reopen?: boolean) => void) => {
        // Chưa hoàn thành, hoặc đã trả lời "Vẫn đã hoàn thành" cho đúng status này -> thêm luôn, không hỏi lại.
        if (!isEffectivelyCompleted(task) || hasKeepDoneAck(task, getEffectiveStatusCode(task))) {
            doAdd();
            return;
        }
        const ref = modal.confirm({
            title: 'Task này đã hoàn thành chưa?',
            content: `Task "${task.title}" đang ở trạng thái đã hoàn thành. Bạn vừa thêm checklist mới - Task đã hoàn thành thật sự chưa?`,
            okText: 'Chưa hoàn thành, cần làm tiếp',
            cancelText: 'Vẫn đã hoàn thành',
            onOk: () => doAdd(true),
            onCancel: () => {
                ackKeepDone(task);
                doAdd();
            },
        });
        return ref;
    };

    return { guardTick, guardAdd, markTaskStatusAfterTick, markTaskReopened };
}
