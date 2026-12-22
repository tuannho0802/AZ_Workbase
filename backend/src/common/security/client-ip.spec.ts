import { getClientIp, getDirectClientIp, isTrustedProxyRequest, normalizeIp } from './client-ip';

describe('client-ip (P3.2)', () => {
    it('normalizeIp: bỏ tiền tố ::ffff:, chuẩn hoá chữ thường, từ chối rác', () => {
        expect(normalizeIp('::ffff:1.2.3.4')).toBe('1.2.3.4');
        expect(normalizeIp('  2001:DB8::1 ')).toBe('2001:db8::1');
        expect(normalizeIp('')).toBeNull();
        expect(normalizeIp(undefined)).toBeNull();
        expect(normalizeIp('1.2.3.4; DROP TABLE')).toBeNull();
        expect(normalizeIp('a'.repeat(46))).toBeNull();
    });

    it('getClientIp: ưu tiên header x-az-client-ip, fallback req.ip', () => {
        expect(getClientIp({ headers: { 'x-az-client-ip': '9.9.9.9' }, ip: '1.1.1.1' })).toBe('9.9.9.9');
        expect(getClientIp({ headers: {}, ip: '::ffff:1.1.1.1' })).toBe('1.1.1.1');
        expect(getClientIp({ headers: { 'x-az-client-ip': '  ' }, ip: '1.1.1.1' })).toBe('1.1.1.1');
    });

    it('getDirectClientIp: CHỈ req.ip, bỏ qua header do client tự gắn', () => {
        expect(getDirectClientIp({ headers: { 'x-az-client-ip': '9.9.9.9' }, ip: '1.1.1.1' })).toBe('1.1.1.1');
        expect(getDirectClientIp({ headers: {} })).toBeNull();
    });
    describe('SECURITY-RL-01: chỉ tin x-az-client-ip khi kèm secret nội bộ', () => {
        const env = { FIREWALL_BYPASS_SECRET: 's3cret-value', NODE_ENV: 'test' } as NodeJS.ProcessEnv;

        it('BE có secret: thiếu/sai secret -> bỏ qua header (dùng req.ip)', () => {
            expect(getClientIp({ headers: { 'x-az-client-ip': '9.9.9.9' }, ip: '1.1.1.1' }, env)).toBe('1.1.1.1');
            expect(
                getClientIp({ headers: { 'x-az-client-ip': '9.9.9.9', 'x-az-internal-secret': 's3cret-valuX' }, ip: '1.1.1.1' }, env),
            ).toBe('1.1.1.1');
            expect(
                getClientIp({ headers: { 'x-az-client-ip': '9.9.9.9', 'x-az-internal-secret': 'short' }, ip: '1.1.1.1' }, env),
            ).toBe('1.1.1.1');
        });

        it('BE có secret: đúng secret -> dùng header', () => {
            expect(
                getClientIp({ headers: { 'x-az-client-ip': '9.9.9.9', 'x-az-internal-secret': 's3cret-value' }, ip: '1.1.1.1' }, env),
            ).toBe('9.9.9.9');
            expect(isTrustedProxyRequest({ headers: { 'x-az-internal-secret': 's3cret-value' } }, env)).toBe(true);
        });

        it('header không phải IP (chuỗi rác) KHÔNG còn được dùng làm khoá throttle - kể cả chế độ cũ', () => {
            const legacy = { NODE_ENV: 'test' } as NodeJS.ProcessEnv;
            expect(getClientIp({ headers: { 'x-az-client-ip': 'random-' + 'x'.repeat(30) }, ip: '1.1.1.1' }, legacy)).toBe('1.1.1.1');
            expect(getClientIp({ headers: { 'x-az-client-ip': '9.9.9.9' }, ip: '1.1.1.1' }, legacy)).toBe('9.9.9.9');
        });
    });
});
