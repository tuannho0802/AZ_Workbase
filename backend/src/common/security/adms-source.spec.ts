import { isAllowedAdmsSource, parseAllowedIps } from './adms-source';

describe('adms-source (SECURITY-ADMS-01)', () => {
  it('chưa cấu hình ZK_ADMS_ALLOWED_IPS -> giữ hành vi cũ (cho mọi IP)', () => {
    expect(isAllowedAdmsSource('8.8.8.8', {} as NodeJS.ProcessEnv)).toBe(true);
    expect(isAllowedAdmsSource(undefined, { ZK_ADMS_ALLOWED_IPS: ' , ' } as NodeJS.ProcessEnv)).toBe(true);
  });

  it('có cấu hình -> chỉ IP trong danh sách (chuẩn hoá ::ffff:)', () => {
    const env = { ZK_ADMS_ALLOWED_IPS: '113.161.1.2, 2001:db8::1' } as NodeJS.ProcessEnv;
    expect(isAllowedAdmsSource('113.161.1.2', env)).toBe(true);
    expect(isAllowedAdmsSource('::ffff:113.161.1.2', env)).toBe(true);
    expect(isAllowedAdmsSource('2001:DB8::1', env)).toBe(true);
    expect(isAllowedAdmsSource('113.161.1.3', env)).toBe(false);
    expect(isAllowedAdmsSource(undefined, env)).toBe(false);
  });

  it('parseAllowedIps bỏ giá trị rác', () => {
    expect([...parseAllowedIps('1.2.3.4,abc;drop,,5.6.7.8')]).toEqual(['1.2.3.4', '5.6.7.8']);
  });
});
