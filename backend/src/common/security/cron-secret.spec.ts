import { HttpException } from '@nestjs/common';
import { assertCronSecretAllowQuery, safeSecretEquals } from './cron-secret';

describe('cron-secret (SECURITY-CRON-01)', () => {
  const env = { CRON_SECRET: 'cron-secret-123' } as NodeJS.ProcessEnv;
  const status = (fn: () => void): number | null => {
    try {
      fn();
      return null;
    } catch (e) {
      return (e as HttpException).getStatus();
    }
  };

  it('safeSecretEquals: khớp / lệch độ dài / rỗng', () => {
    expect(safeSecretEquals('abc', 'abc')).toBe(true);
    expect(safeSecretEquals('abd', 'abc')).toBe(false);
    expect(safeSecretEquals('ab', 'abc')).toBe(false);
    expect(safeSecretEquals('', 'abc')).toBe(false);
    expect(safeSecretEquals('abc', undefined)).toBe(false);
  });

  it('thiếu CRON_SECRET -> 503; sai -> 401; đúng qua header / Bearer / query -> qua', () => {
    expect(
      status(() =>
        assertCronSecretAllowQuery(
          'x',
          undefined,
          undefined,
          {} as NodeJS.ProcessEnv,
        ),
      ),
    ).toBe(503);
    expect(
      status(() =>
        assertCronSecretAllowQuery(undefined, undefined, undefined, env),
      ),
    ).toBe(401);
    expect(
      status(() =>
        assertCronSecretAllowQuery('wrong', undefined, undefined, env),
      ),
    ).toBe(401);
    expect(
      status(() =>
        assertCronSecretAllowQuery(
          undefined,
          'cron-secret-123',
          undefined,
          env,
        ),
      ),
    ).toBeNull();
    expect(
      status(() =>
        assertCronSecretAllowQuery(
          undefined,
          undefined,
          'Bearer cron-secret-123',
          env,
        ),
      ),
    ).toBeNull();
    expect(
      status(() =>
        assertCronSecretAllowQuery(
          'cron-secret-123',
          undefined,
          undefined,
          env,
        ),
      ),
    ).toBeNull();
  });

  it('header sai KHÔNG bị query đúng "cứu" (ưu tiên header như bản cũ)', () => {
    expect(
      status(() =>
        assertCronSecretAllowQuery('cron-secret-123', 'wrong', undefined, env),
      ),
    ).toBe(401);
  });
});
