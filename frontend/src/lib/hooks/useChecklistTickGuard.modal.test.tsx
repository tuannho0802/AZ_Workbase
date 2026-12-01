import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App, Button } from 'antd';
import { useChecklistTickGuard, __resetStatusOverrides, markTaskReopened } from './useChecklistTickGuard';

function Harness({ doTick }: { doTick: (code?: string) => void }) {
    const { guardTick } = useChecklistTickGuard();
    return (
        <Button onClick={() => guardTick({ id: 1, title: 'Test review', status: { code: 'in_progress' } }, { isTicking: true, remainingUndone: 1 }, doTick)}>
            tick
        </Button>
    );
}

describe('useChecklistTickGuard - tick mục cuối: 3 lựa chọn', () => {
    const setup = async () => {
        __resetStatusOverrides();
        document.body.innerHTML = '';
        const doTick = vi.fn();
        render(
            <App>
                <Harness doTick={doTick} />
            </App>,
        );
        await userEvent.click(screen.getByRole('button', { name: 'tick' }));
        await screen.findAllByText('Task này của bạn đã xong?');
        return doTick;
    };

    it('"Có, đã xong" -> tick + chuyển Hoàn thành (completed)', async () => {
        const doTick = await setup();
        await userEvent.click(screen.getByRole('button', { name: 'Có, đã xong' }));
        expect(doTick).toHaveBeenCalledWith('completed');
    });

    it('"Đã xong, cần Review trước" -> tick + chuyển Xem xét (in_review)', async () => {
        const doTick = await setup();
        await userEvent.click(screen.getByRole('button', { name: 'Đã xong, cần Review trước' }));
        expect(doTick).toHaveBeenCalledWith('in_review');
    });

    it('"Không" -> KHÔNG tick', async () => {
        const doTick = await setup();
        await userEvent.click(screen.getByRole('button', { name: 'Không' }));
        expect(doTick).not.toHaveBeenCalled();
    });
});

function Harness2({
    status,
    isTicking,
    doTick,
    doAdd,
}: {
    status: { code: string; isDoneState?: boolean };
    isTicking: boolean;
    doTick: (code?: string, intent?: { reopen?: boolean }) => void;
    doAdd: (reopen?: boolean) => void;
}) {
    const { guardTick, guardAdd } = useChecklistTickGuard();
    const task = { id: 2, title: 'Test review', status };
    return (
        <>
            <Button onClick={() => guardTick(task, { isTicking, remainingUndone: 0 }, doTick)}>toggle</Button>
            <Button onClick={() => guardAdd(task, doAdd)}>add</Button>
        </>
    );
}

describe('useChecklistTickGuard - BỎ TICK / THÊM trên Task đã hoàn thành', () => {
    const mount = (isTicking = false) => {
        __resetStatusOverrides();
        document.body.innerHTML = '';
        const doTick = vi.fn();
        const doAdd = vi.fn();
        render(
            <App>
                <Harness2 status={{ code: 'completed', isDoneState: true }} isTicking={isTicking} doTick={doTick} doAdd={doAdd} />
            </App>,
        );
        return { doTick, doAdd };
    };

    it('bỏ tick -> hỏi; "Chưa xong, cần làm tiếp" -> bỏ tick + reopen', async () => {
        const { doTick } = mount();
        await userEvent.click(screen.getByRole('button', { name: 'toggle' }));
        await screen.findAllByText('Task này chưa hoàn thành?');
        await userEvent.click(screen.getByRole('button', { name: 'Chưa xong, cần làm tiếp' }));
        expect(doTick).toHaveBeenCalledWith(undefined, { reopen: true });
    });

    it('"Vẫn đã hoàn thành" -> chỉ bỏ tick, lần THÊM checklist sau KHÔNG hỏi lại', async () => {
        const { doTick, doAdd } = mount();
        await userEvent.click(screen.getByRole('button', { name: 'toggle' }));
        await screen.findAllByText('Task này chưa hoàn thành?');
        await userEvent.click(screen.getByRole('button', { name: 'Vẫn đã hoàn thành' }));
        expect(doTick).toHaveBeenCalledWith(undefined);
        await userEvent.click(screen.getByRole('button', { name: 'add' }));
        expect(doAdd).toHaveBeenCalledWith();
        expect(screen.queryAllByText('Task này đã hoàn thành chưa?')).toHaveLength(0);
    });

    it('sau khi mở lại Task (reopen) -> thêm checklist tiếp KHÔNG hỏi lại dù props còn status cũ', async () => {
        const { doAdd } = mount();
        markTaskReopened({ id: 2, title: 'Test review', status: { code: 'completed', isDoneState: true } });
        await userEvent.click(screen.getByRole('button', { name: 'add' }));
        expect(doAdd).toHaveBeenCalledWith();
        expect(screen.queryAllByText('Task này đã hoàn thành chưa?')).toHaveLength(0);
    });
});

