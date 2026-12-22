import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { GroupCustomersQueryDto } from './group-customers-query.dto';

const errorsOf = async (plain: Record<string, unknown>) =>
  validate(plainToInstance(GroupCustomersQueryDto, plain), { whitelist: true, forbidNonWhitelisted: true });

describe('GroupCustomersQueryDto', () => {
  it('hợp lệ: page/limit ép số, limit tối đa 50', async () => {
    expect(await errorsOf({ page: '2', limit: '50', search: 'An', status: 'closed', source: 'Zalo' })).toHaveLength(0);
    expect((await errorsOf({ limit: '51' })).length).toBeGreaterThan(0);
    expect((await errorsOf({ page: '0' })).length).toBeGreaterThan(0);
  });

  it('B4-17 search/status/source quá dài -> 400', async () => {
    expect((await errorsOf({ search: 'a'.repeat(101) })).length).toBeGreaterThan(0);
    expect((await errorsOf({ status: 's'.repeat(51) })).length).toBeGreaterThan(0);
    expect((await errorsOf({ source: 'x'.repeat(101) })).length).toBeGreaterThan(0);
  });
});
