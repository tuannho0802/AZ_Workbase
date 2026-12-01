import { describe, expect, it, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { App, Button } from 'antd';
import { useChecklistTickGuard, __resetStatusOverrides } from './useChecklistTickGuard';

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
