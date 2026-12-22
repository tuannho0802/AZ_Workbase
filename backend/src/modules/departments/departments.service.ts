import { Injectable, NotFoundException, ConflictException, BadRequestException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import { Department } from '../../database/entities/department.entity';
import { DepartmentManager } from '../../database/entities/department-manager.entity';
import { User } from '../../database/entities/user.entity';
import { Customer } from '../../database/entities/customer.entity';
import { Role } from '../../common/enums/role.enum';
import { CreateDepartmentDto } from './dto/create-department.dto';
import { UpdateDepartmentDto } from './dto/update-department.dto';
import { DeleteDepartmentDto } from './dto/delete-department.dto';
import { AuditService } from '../audit/audit.service';

// [AUDIT a2] Mã lỗi MySQL cần dịch sang 4xx thay vì để lọt 500:
//  - 1062 ER_DUP_ENTRY: 2 request tạo/đổi cùng tên phòng ban chạy song song đều qua bước "check rồi ghi" -> request
//    sau đụng UNIQUE `departments.name`.
//  - 1451 ER_ROW_IS_REFERENCED_2: DELETE phòng ban vỡ FK (vd. 1 nhân viên vừa được gán vào phòng này giữa lúc kiểm tra
//    và lúc xoá).
const mysqlErrno = (err: unknown): number | undefined => {
  if (typeof err !== 'object' || err === null) return undefined;
  const e = err as {
    errno?: number;
    code?: string;
    driverError?: { errno?: number; code?: string };
  };
  const code = e.code ?? e.driverError?.code;
  if (code === 'ER_DUP_ENTRY') return 1062;
  if (code === 'ER_ROW_IS_REFERENCED_2' || code === 'ER_ROW_IS_REFERENCED')
    return 1451;
  return e.errno ?? e.driverError?.errno;
};

@Injectable()
export class DepartmentsService {
  constructor(
    @InjectRepository(Department)
    private readonly departmentRepository: Repository<Department>,
    @InjectRepository(DepartmentManager)
    private readonly departmentManagerRepository: Repository<DepartmentManager>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    @InjectRepository(Customer)
    private readonly customerRepository: Repository<Customer>,
    private readonly auditService: AuditService,
  ) {}

  /**
   * Danh sách phòng ban, kèm PREVIEW nhân viên (id/name, KHÔNG kèm email/
   * role/thông tin khác) đang thuộc từng phòng - phục vụ UI trang
   * /phong-ban hiển thị dạng "Tên A +N" ở cột "Nhân viên" mà không cần Drawer
   * gọi thêm request nào chỉ để đếm số lượng.
   *
   * Chỉ 2 QUERY DUY NHẤT bất kể có bao nhiêu phòng ban (KHÔNG N+1: không
   * query riêng cho từng phòng) - query 1 lấy danh sách phòng, query 2 lấy
   * TOÀN BỘ user active thuộc các phòng đó 1 lần, rồi gom nhóm ở tầng ứng
   * dụng (JS Map), không phải tại DB.
   *
   * Khi cần xem ĐẦY ĐỦ chi tiết nhân viên (email, role...) - vd mở Drawer -
   * FE tự gọi riêng `GET /users?departmentId=X`, KHÔNG dùng field
   * `employees` rút gọn ở đây (tránh nhúng dữ liệu nặng cho MỌI phòng ban
   * trong khi người dùng chỉ xem chi tiết 1 phòng tại 1 thời điểm).
   */
  async findAll() {
    const departments = await this.departmentRepository.find({
      where: { isActive: true },
      order: { name: 'ASC' },
    });

    if (departments.length === 0) return [];

    const deptIds = departments.map((d) => d.id);
    const users = await this.userRepository.find({
      where: { departmentId: In(deptIds), isActive: true },
      select: ['id', 'name', 'departmentId'],
      order: { name: 'ASC' },
    });

    const employeesByDept = new Map<number, { id: number; name: string }[]>();
    for (const u of users) {
      if (u.departmentId == null) continue;
      const list = employeesByDept.get(u.departmentId) ?? [];
      list.push({ id: u.id, name: u.name });
      employeesByDept.set(u.departmentId, list);
    }

    // Managers (nhiều-nhiều, xem department-manager.entity.ts) - THÊM 2
    // QUERY (không N+1: 1 query lấy hết dòng department_managers của các
    // phòng ban này, 1 query lấy hết user liên quan) rồi JOIN ở tầng ứng
    // dụng, CÙNG 1 pattern với employeesByDept ở trên.
    const managerRows = await this.departmentManagerRepository.find({
      where: { departmentId: In(deptIds) },
    });
    const managerUserIds = [...new Set(managerRows.map((r) => r.userId))];
    const managerUsers = managerUserIds.length
      ? await this.userRepository.find({
        where: { id: In(managerUserIds) },
        select: ['id', 'name', 'role'],
      })
      : [];
    const managerUserById = new Map(managerUsers.map((u) => [u.id, u]));

    const managersByDept = new Map<number, { id: number; name: string; role: string }[]>();
    for (const row of managerRows) {
      const u = managerUserById.get(row.userId);
      if (!u) continue; // phòng thủ - không nên xảy ra do FK RESTRICT ở user_id
      const list = managersByDept.get(row.departmentId) ?? [];
      list.push({ id: u.id, name: u.name, role: u.role });
      managersByDept.set(row.departmentId, list);
    }

    return departments.map((d) => ({
      ...d,
      employees: employeesByDept.get(d.id) ?? [],
      managers: managersByDept.get(d.id) ?? [],
    }));
  }

  /**
   * Danh sách phòng ban PUBLIC (không cần đăng nhập) - dùng cho form đăng ký
   * tài khoản công khai (POST /auth/register). Chỉ trả id/name - KHÔNG trả
   * các field khác (createdAt, isActive...) để không lộ thừa dữ liệu nội bộ
   * qua 1 endpoint không yêu cầu xác thực.
   */
  async findAllPublic(): Promise<{ id: number; name: string; color: string }[]> {
    return this.departmentRepository.find({
      where: { isActive: true },
      order: { name: 'ASC' },
      // ⚠️ MỚI - thêm `color` (không nhạy cảm, khác description/isSystem đã
      // cố tình giữ ẩn) để form đăng ký công khai cũng vẽ được Tag màu đồng
      // bộ với mọi dropdown chọn Phòng ban khác trong app (báo qua rà soát
      // FE 2026-09-14).
      select: ['id', 'name', 'color'],
    });
  }

  async findOne(id: number) {
    const department = await this.departmentRepository.findOne({ where: { id } });
    if (!department) {
      throw new NotFoundException(`Không tìm thấy phòng ban với ID ${id}`);
    }
    return department;
  }

  /**
   * ⚠️ FIX BUG THẬT (rà soát audit log toàn hệ thống - cùng đợt fix
   * `targetUser`/`itemId`/`role`/assignment `status` ở các module khác):
   * trước đây `remove()` log thẳng `...department` (spread nguyên entity)
   * vào audit - lộ cột `managerUserId` (ĐÃ DEPRECATED, không còn được
   * ghi/đọc ở bất kỳ đâu khác - xem comment ở `department.entity.ts`, giữ
   * cột lại trong DB chỉ vì lý do an toàn dữ liệu lịch sử) ra UI dưới dạng
   * ID trần trụi vô nghĩa, đồng thời field `name`/`description` bị
   * `AuditDiffViewer.FIELD_LABELS` gán nhãn chung "Họ và tên" (đúng cho
   * Customer/User, SAI ngữ cảnh cho Department - FE đã fix bằng nhãn theo
   * ngữ cảnh action `DEPARTMENT`, xem `CONTEXTUAL_FIELD_LABELS`).
   *
   * Snapshot RIÊNG, liệt kê tường minh field muốn log - KHÔNG đưa
   * `managerUserId` vào đây (cột đã bỏ dùng, không đáng hiển thị, và
   * "quản lý phòng ban" thật sự nằm ở bảng `department_managers` nhiều-nhiều,
   * xem field `managers` được đính thêm riêng ở `update()` khi có đổi).
   */
  private buildDepartmentAuditSnapshot(department: Department): Record<string, unknown> {
    return {
      name: department.name,
      description: department.description,
      color: department.color,
      isActive: department.isActive,
    };
  }

  // ⚠️ MỚI (rà soát audit log toàn hệ thống): trước đây module Phòng ban CHỈ
  // log DELETE_DEPARTMENT, hoàn toàn không có audit cho CREATE/UPDATE - không
  // đồng bộ với Customer/User/Task (đều log đủ CREATE/UPDATE/DELETE).
  // `userId` để optional (không bắt buộc) để không phá các lời gọi cũ (test
  // hiện có gọi `create(dto)`/`update(id, dto)` không kèm userId) - thiếu
  // thì chỉ đơn giản là bỏ qua bước ghi log, không throw lỗi.
  async create(dto: CreateDepartmentDto, userId?: number) {
    const existing = await this.departmentRepository.findOne({ where: { name: dto.name } });
    if (existing) {
      throw new ConflictException('Tên phòng ban đã tồn tại');
    }

    const department = this.departmentRepository.create(dto);
    const saved = await this.saveDepartment(department);

    if (userId) {
      this.auditService.logActionAsync(
        userId,
        'CREATE_DEPARTMENT',
        'department',
        saved.id,
        null,
        this.buildDepartmentAuditSnapshot(saved),
      );
    }

    return saved;
  }

  /** [AUDIT a2] `save()` kèm dịch ER_DUP_ENTRY (trùng tên do 2 request song song) sang 409 thay vì 500. */
  private async saveDepartment(department: Department): Promise<Department> {
    try {
      return await this.departmentRepository.save(department);
    } catch (err) {
      if (mysqlErrno(err) === 1062)
        throw new ConflictException('Tên phòng ban đã tồn tại');
      throw err;
    }
  }

  async update(id: number, dto: UpdateDepartmentDto, userId?: number) {
    const department = await this.findOne(id);

    // Snapshot TRƯỚC khi sửa (mirror pattern `before`/`after` đã áp dụng cho
    // Customer/User/Task) - lấy luôn danh sách Manager hiện tại để so sánh
    // sau khi transaction bên dưới có thể đã thay đổi.
    const before = this.buildDepartmentAuditSnapshot(department);
    const beforeManagerUserIds = (
      await this.departmentManagerRepository.find({ where: { departmentId: id }, select: ['userId'] })
    ).map((r) => r.userId);

    if (dto.name && dto.name !== department.name) {
      const existing = await this.departmentRepository.findOne({ where: { name: dto.name } });
      if (existing) {
        throw new ConflictException('Tên phòng ban đã tồn tại');
      }
    }

    // ⚠️ FIX PERMISSIONS.md mục 2.9 (blocker, đã fix) + yêu cầu 2026-09-11
    // (mở rộng: cho phép NHIỀU Manager/Assistant cùng quản lý 1 phòng ban,
    // không còn giới hạn 1-1 như cột managerUserId cũ - xem
    // department-manager.entity.ts + migration CreateDepartmentManagers).
    //
    // managerUserIds THAY THẾ TOÀN BỘ danh sách Manager hiện tại của phòng
    // ban này (không phải thêm/bớt từng phần) - đơn giản hoá hợp đồng API,
    // khớp đúng cách Select mode="multiple" ở FE luôn gửi lại toàn bộ danh
    // sách đang chọn. Không truyền field này (undefined) = không đụng gì.
    //
    // Validate: MỌI user trong danh sách PHẢI thuộc nhóm role "quản trị"
    // (Admin/Assistant/Manager) và đang active - tránh gán nhầm 1 Employee
    // làm "manager" (Employee về nguyên tắc CHỈ nên ở scope='own', gán
    // Employee làm mốc quy chiếu phòng ban cho role khác là sai ý đồ nghiệp
    // vụ, dù kỹ thuật không sai) khiến rule phân quyền theo phòng ban bị sai
    // lệch ở MỌI module liên quan (CustomerAccessHelper/UsersAccessHelper/
    // LeaveRequestsService/ZkDeviceService).
    if (dto.managerUserIds !== undefined) {
      const managerUserIds = [...new Set(dto.managerUserIds)];

      if (managerUserIds.length > 0) {
        const candidates = await this.userRepository.find({ where: { id: In(managerUserIds) } });
        if (candidates.length !== managerUserIds.length) {
          const foundIds = candidates.map((u) => u.id);
          const missing = managerUserIds.filter((uid) => !foundIds.includes(uid));
          throw new NotFoundException(
            `Không tìm thấy user để gán làm Manager phòng ban: ${missing.join(', ')}`,
          );
        }
        const invalidRoleUser = candidates.find(
          (u) => u.role !== Role.MANAGER && u.role !== Role.ASSISTANT && u.role !== Role.ADMIN,
        );
        if (invalidRoleUser) {
          throw new BadRequestException(
            `Chỉ có thể gán user có vai trò Admin/Assistant/Manager làm người quản lý phòng ban (user #${invalidRoleUser.id} không hợp lệ)`,
          );
        }
        const inactiveUser = candidates.find((u) => !u.isActive);
        if (inactiveUser) {
          throw new BadRequestException(
            `Không thể gán Manager đang bị khoá tài khoản (isActive = false): user #${inactiveUser.id}`,
          );
        }
      }

      // Xoá hết rồi chèn lại trong 1 transaction - tránh trạng thái nửa vời
      // (vd mất hết Manager cũ nhưng insert danh sách mới bị lỗi giữa chừng).
      await this.departmentManagerRepository.manager.transaction(async (manager) => {
        await manager.delete(DepartmentManager, { departmentId: id });
        if (managerUserIds.length > 0) {
          await manager.insert(
            DepartmentManager,
            managerUserIds.map((userId) => ({ departmentId: id, userId })),
          );
        }
      });
    }

    const { managerUserIds: _ignoredManagerUserIds, ...rest } = dto;
    this.departmentRepository.merge(department, rest);
    const saved = await this.saveDepartment(department);

    const currentManagerUserIds = (
      await this.departmentManagerRepository.find({ where: { departmentId: id }, select: ['userId'] })
    ).map((r) => r.userId);

    // ⚠️ MỚI: chỉ đính kèm field `managers` khi request này CÓ đổi danh sách
    // (dto.managerUserIds !== undefined) - resolve tên qua 1 query duy nhất
    // (gộp cả ID cũ lẫn mới) thay vì log thẳng mảng ID thô như trước (đây
    // vốn là thay đổi HOÀN TOÀN không được audit log trước khi có fix này).
    const after = this.buildDepartmentAuditSnapshot(saved);
    if (dto.managerUserIds !== undefined) {
      const allManagerIds = [...new Set([...beforeManagerUserIds, ...currentManagerUserIds])];
      const managerUsers = allManagerIds.length
        ? await this.userRepository.find({ where: { id: In(allManagerIds) }, select: ['id', 'name'] })
        : [];
      const nameOf = (uid: number) => managerUsers.find((u) => u.id === uid)?.name ?? null;
      (before as Record<string, unknown>).managers = beforeManagerUserIds.map((uid) => ({ id: uid, name: nameOf(uid) }));
      (after as Record<string, unknown>).managers = currentManagerUserIds.map((uid) => ({ id: uid, name: nameOf(uid) }));
    }

    if (userId) {
      this.auditService.logActionAsync(userId, 'UPDATE_DEPARTMENT', 'department', id, before, after);
    }

    return { ...saved, managerUserIds: currentManagerUserIds };
  }

  /**
   * Xoá phòng ban - CÓ ĐỦ RÀNG BUỘC AN TOÀN theo đúng yêu cầu nghiệp vụ
   * (KHÔNG dùng migration để xoá dữ liệu, luôn qua endpoint có kiểm tra):
   *
   * 1. Không cho xoá nếu đây là phòng ban CUỐI CÙNG (hệ thống phải luôn còn
   *    tối thiểu 1 phòng ban - tức là chỉ xoá được khi đang có >= 2 phòng
   *    ban tồn tại trước khi xoá).
   * 2. Nếu phòng ban sắp xoá còn User nào đang thuộc về (user.department_id
   *    = phòng ban này) - BẮT BUỘC phải truyền `moveUsersToDepartmentId`
   *    (1 phòng ban khác đang tồn tại) để di dời toàn bộ User đó sang
   *    trước khi xoá. Không tự ý chọn hộ 1 phòng ban ngẫu nhiên - từ chối
   *    rõ ràng nếu thiếu tham số này, để người gọi (Admin) chủ động quyết
   *    định đích di dời.
   *    (Khớp đúng ràng buộc DB thật: users.department_id có FK
   *    `ON DELETE NO ACTION` - nếu không di dời trước, MySQL sẽ tự chặn
   *    bằng lỗi FK constraint; ở đây chủ động kiểm tra + thông báo rõ ràng
   *    bằng tiếng Việt thay vì để lộ lỗi SQL thô ra ngoài.)
   * 3. Customer đang thuộc phòng ban này KHÔNG bắt buộc di dời - FK
   *    `customers.department_id` đã là `ON DELETE SET NULL` sẵn (khách
   *    hàng chỉ mất gán phòng ban, không bị lỗi/mất dữ liệu) - vẫn LOG rõ
   *    số lượng bị ảnh hưởng vào audit log để Admin biết mà rà soát lại
   *    nếu cần gán lại phòng ban cho các khách hàng đó.
   * 4. Ghi audit log đầy đủ (loại action DELETE_DEPARTMENT), lưu lại toàn
   *    bộ dữ liệu phòng ban đã xoá + số user đã di dời + số customer bị
   *    ảnh hưởng - phục vụ truy vết sau này (không thể hoàn tác qua UI,
   *    audit log là nơi duy nhất còn giữ lại thông tin phòng ban đã mất).
   */
  async remove(id: number, dto: DeleteDepartmentDto, adminId: number) {
    const department = await this.findOne(id);

    const totalDepartments = await this.departmentRepository.count();
    if (totalDepartments <= 1) {
      throw new BadRequestException(
        'Không thể xoá phòng ban cuối cùng - hệ thống phải luôn còn tối thiểu 1 phòng ban.',
      );
    }

    // withDeleted: nhân viên trong Thùng rác VẪN giữ department_id, FK users.department_id là NO ACTION -> bỏ
    // sót họ thì DELETE phòng ban ném lỗi FK (500). Di dời cả họ để khôi phục sau này vẫn có phòng ban hợp lệ.
    const usersInDept = await this.userRepository.find({
      where: { departmentId: id },
      select: ['id', 'name', 'deletedAt'],
      withDeleted: true,
    });

    // Tên phòng ban đích (nếu có di dời) - khai báo NGOÀI block if bên dưới
    // để dùng lại lúc dựng `oldData` cho audit log (tránh raw ID thô).
    let targetDeptName: string | null = null;

    if (usersInDept.length > 0) {
      if (!dto.moveUsersToDepartmentId) {
        throw new BadRequestException(
          `Phòng ban "${department.name}" đang có ${usersInDept.length} nhân viên ` +
          `(${usersInDept.map((u) => (u.deletedAt ? `${u.name} - trong Thùng rác` : u.name)).join(', ')}). ` +
          'Vui lòng chọn 1 phòng ban khác để di dời họ sang trước khi xoá ' +
          '(truyền moveUsersToDepartmentId).',
        );
      }

      if (dto.moveUsersToDepartmentId === id) {
        throw new BadRequestException(
          'Phòng ban đích để di dời phải KHÁC với phòng ban đang xoá.',
        );
      }

      const targetDept = await this.departmentRepository.findOne({
        where: { id: dto.moveUsersToDepartmentId },
      });
      if (!targetDept) {
        throw new NotFoundException(
          `Không tìm thấy phòng ban đích (ID ${dto.moveUsersToDepartmentId}) để di dời nhân viên`,
        );
      }
      // [AUDIT a2] Phòng đích đang bị vô hiệu hoá (isActive=false) không xuất hiện ở GET /departments, dropdown, form
      // đăng ký... -> nhân viên bị dời sang đó "biến mất" khỏi mọi danh sách theo phòng ban.
      if (targetDept.isActive === false) {
        throw new BadRequestException(
          `Phòng ban đích "${targetDept.name}" đang bị vô hiệu hoá - hãy chọn 1 phòng ban đang hoạt động.`,
        );
      }
      targetDeptName = targetDept.name;
    }

    // Đếm (KHÔNG bắt buộc di dời - FK đã SET NULL sẵn, chỉ để ghi audit)
    const affectedCustomersCount = await this.customerRepository.count({
      where: { departmentId: id },
      withDeleted: true, // KH trong Thùng rác cũng mất gán phòng ban (FK SET NULL)
    });

    const oldData = {
      ...this.buildDepartmentAuditSnapshot(department),
      movedUsersCount: usersInDept.length,
      // ⚠️ FIX BUG THẬT (đợt rà soát toàn bộ audit log theo yêu cầu người
      // dùng - cùng lớp bug với `positionId` ở `users.service.ts`): trước
      // đây log thẳng ID phòng ban đích thô (`dto.moveUsersToDepartmentId`),
      // UI hiển thị số vô nghĩa. `targetDept` đã được fetch ở trên (bắt buộc
      // phải tồn tại mới cho xoá) - dùng lại luôn, không query thêm lần nào.
      movedUsersTo: dto.moveUsersToDepartmentId != null
        ? { id: dto.moveUsersToDepartmentId, name: targetDeptName }
        : null,
      affectedCustomersCount,
    };

    // [AUDIT a2] Di dời nhân viên + xoá phòng ban trong CÙNG 1 transaction. Trước đây là 2 lệnh rời: nếu DELETE lỗi
    // (vd. FK users.department_id NO ACTION vì 1 nhân viên vừa được gán vào phòng này sau bước di dời) thì nhân viên
    // ĐÃ bị chuyển phòng nhưng phòng ban vẫn còn + API trả 500. UPDATE trong transaction giữ khoá (next-key) trên
    // index department_id nên thao tác gán mới song song phải chờ tới khi xoá xong.
    try {
      await this.departmentRepository.manager.transaction(async (manager) => {
        if (usersInDept.length > 0) {
          await manager
            .createQueryBuilder()
            .update(User)
            .set({ departmentId: dto.moveUsersToDepartmentId })
            .where('department_id = :id', { id })
            .execute();
        }
        await manager.delete(Department, id);
      });
    } catch (err) {
      if (mysqlErrno(err) === 1451) {
        throw new ConflictException(
          `Phòng ban "${department.name}" vừa có thêm nhân viên/dữ liệu liên quan trong lúc xoá - vui lòng tải lại và thử lại.`,
        );
      }
      throw err;
    }

    this.auditService.logActionAsync(
      adminId,
      'DELETE_DEPARTMENT',
      'department',
      id,
      oldData,
      null,
    );

    return {
      message: `Đã xoá phòng ban "${department.name}"`,
      movedUsersCount: usersInDept.length,
      affectedCustomersCount,
    };
  }
}