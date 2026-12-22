import 'reflect-metadata';
import { BadRequestException } from '@nestjs/common';
import { LinkGroupsController } from './link-groups.controller';

describe('LinkGroupsController', () => {
  const groupsService: any = { findAll: jest.fn().mockResolvedValue([]) };
  const ctrl = new LinkGroupsController(groupsService);

  beforeEach(() => jest.clearAllMocks());

  it('findAll: categoryId hợp lệ -> parse số, activeOnly="true" -> true', async () => {
    await ctrl.findAll('3', 'true');
    expect(groupsService.findAll).toHaveBeenCalledWith(3, true);
  });

  it('findAll: không truyền categoryId -> không lọc', async () => {
    await ctrl.findAll(undefined, undefined);
    expect(groupsService.findAll).toHaveBeenCalledWith(undefined, false);
  });

  it.each(['abc', '1abc', '-1', '0', '1.5', '99999999999999999999'])(
    'B4-16 findAll: categoryId không hợp lệ "%s" -> 400 (trước đây parseInt ra NaN/rác rồi đẩy xuống SQL -> 500 hoặc lọc sai)',
    async (raw) => {
      await expect(ctrl.findAll(raw, undefined)).rejects.toBeInstanceOf(BadRequestException);
      expect(groupsService.findAll).not.toHaveBeenCalled();
    },
  );
});
