import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { CreateCustomerStatusDto } from './create-customer-status.dto';
import { UpdateCustomerStatusDto } from './update-customer-status.dto';

const errorsOf = (cls: new () => object, plain: object) =>
  validateSync(plainToInstance(cls, plain), {
    whitelist: true,
    forbidNonWhitelisted: true,
  }).map((e) => e.property);

describe('CustomerStatus DTOs (B2-02 / B2-06)', () => {
  it('[B2-02] tên toàn khoảng trắng bị chặn (trước đây "   " qua được @IsNotEmpty)', () => {
    expect(
      errorsOf(CreateCustomerStatusDto, { code: 'abc', name: '   ' }),
    ).toContain('name');
  });

  it('[B2-02] tên được trim 2 đầu, áp dụng cả cho DTO update (PartialType)', () => {
    const dto = plainToInstance(UpdateCustomerStatusDto, {
      name: '  Gọi lại  ',
    });
    expect(dto.name).toBe('Gọi lại');
    expect(validateSync(dto)).toHaveLength(0);
  });

  it('[B2-06] sortOrder vượt phạm vi INT bị chặn ở DTO (trước đây lọt xuống DB -> 500)', () => {
    expect(
      errorsOf(UpdateCustomerStatusDto, { sortOrder: 99999999999 }),
    ).toContain('sortOrder');
    expect(errorsOf(UpdateCustomerStatusDto, { sortOrder: 5 })).toHaveLength(0);
  });

  it('update không cho sửa code', () => {
    expect(errorsOf(UpdateCustomerStatusDto, { code: 'x' })).toContain('code');
  });
});
