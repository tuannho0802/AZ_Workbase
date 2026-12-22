import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { CreateAssignmentGroupDto } from './create-assignment-group.dto';
import { UpdateAssignmentGroupDto } from './update-assignment-group.dto';

const errorsOf = (cls: new () => object, plain: object) =>
  validateSync(plainToInstance(cls, plain)).map((e) => e.property);

describe('AssignmentGroup DTOs (B2-09)', () => {
  it('id <= 0 bị chặn ở DTO (trước đây lọt xuống DB thành lỗi FK 500)', () => {
    expect(
      errorsOf(CreateAssignmentGroupDto, {
        key: 'k',
        name: 'K',
        departmentIds: [0],
      }),
    ).toContain('departmentIds');
    expect(
      errorsOf(UpdateAssignmentGroupDto, {
        departmentIds: [1],
        positionIds: [-3],
      }),
    ).toContain('positionIds');
  });

  it('mảng quá lớn bị chặn (không cho 1 request chèn hàng chục nghìn dòng)', () => {
    const big = Array.from({ length: 5000 }, (_, i) => i + 1);
    expect(
      errorsOf(UpdateAssignmentGroupDto, { departmentIds: big }),
    ).toContain('departmentIds');
  });

  it('payload hợp lệ vẫn qua', () => {
    expect(
      errorsOf(CreateAssignmentGroupDto, {
        key: 'k',
        name: 'K',
        departmentIds: [1, 2],
        positionIds: [3],
      }),
    ).toHaveLength(0);
  });
});
