import { Injectable, BadRequestException, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository, In } from 'typeorm';
import { PeriodicTaskLink } from '../../database/entities/periodic-task-link.entity';
import { PeriodicTask } from '../../database/entities/periodic-task.entity';
import { PeriodType, canLinkAsParent } from '../../common/enums/period-type.enum';
import { PeriodicTasksService, RequestingUser } from './periodic-tasks.service';
import { PeriodicTaskAccessHelper } from './helpers/periodic-task-access.helper';
import { CreatePeriodicTaskLinkDto } from './dto/create-periodic-task-link.dto';
import { PeriodicTaskAuditService, PeriodicTaskAuditAction } from './periodic-task-audit.service';
import { markDeletedAssignees } from './helpers/deleted-assignee.helper';
import { isDuplicateEntryError } from './helpers/db-error.helper';

/**
 * LinkedChildChecklistEntry - "dòng checklist ảo" ứng với 1 Task con TRỰC
 * TIẾP, dùng cho tính năng "tích hợp Task con vào chung Checklist của Task
 * cha" (xem JSDoc đầy đủ ở `getChildrenChecklist()`).
 *
 * CỐ Ý khác hẳn shape `PeriodicTaskChecklistItem` (không có `id`/`position`/
 * `content`/`createdById`) - đây KHÔNG phải checklist item thật, không có
 * route PATCH/DELETE nào áp dụng lên nó (FE không thể lỡ gọi nhầm
 * `/checklist-items/:itemId` với `childTaskId`, 2 khái niệm tách biệt hoàn
 * toàn ngay từ tầng type).
 */
export interface LinkedChildChecklistEntry {
  childTaskId: number;
  title: string;
  /** = `status.isDoneState` của CHÍNH Task con TẠI THỜI ĐIỂM gọi - tự động
   * đổi theo, KHÔNG phải cờ lưu cứng cần đồng bộ thủ công. */
  isDone: boolean;
  status: {
    id: number;
    code: string;
    name: string;
    color: string;
  };
  periodType: PeriodType;
  periodStartDate: string;
  periodEndDate: string;
}

/**
 * PeriodicTaskLinksService - Phase 2 (PLAN mục 6): liên kết phân cấp DAG
 * (multi-parent + skip-level) + rollup % - xem PLAN mục 2.2, 2.3.
 *
 * ⚠️ Mọi thao tác ĐỀU gọi `PeriodicTasksService.findOne()` trước (đúng
 * nguyên tắc "1 cổng gác" đã dùng ở `update()`/`remove()` Phase 1) - Task
 * (cả con LẪN cha) ngoài phạm vi scope của người gọi sẽ tự 404 trước khi
 * kịp chạm bước validate rank/cycle, tránh rò rỉ sự tồn tại của Task ngoài
 * phạm vi qua thông báo lỗi rank/cycle.
 */
/** Giới hạn mở rộng chuỗi (`getLinksAmong` expand) - chặn truy vấn bùng nổ khi DAG lớn. */
const LINKS_EXPAND_MAX_DEPTH = 6;
const LINKS_EXPAND_MAX_NODES = 300;

/** Thông tin gọn 1 Task thuộc chuỗi nhưng ngoài danh sách FE đang hiển thị. */
export interface LinkChainNode {
  id: number;
  title: string;
  periodType: PeriodType;
  periodStartDate: string;
  primaryAssignee: { id: number; name: string } | null;
}

@Injectable()
export class PeriodicTaskLinksService {
  constructor(
    @InjectRepository(PeriodicTaskLink)
    private readonly linkRepo: Repository<PeriodicTaskLink>,
    @InjectRepository(PeriodicTask)
    private readonly taskRepo: Repository<PeriodicTask>,
    private readonly tasksService: PeriodicTasksService,
    private readonly auditService: PeriodicTaskAuditService,
  ) { }

  /**
   * Chống chu trình (PLAN mục 2.2 bước 2): BFS đi NGƯỢC LÊN từ `parentId`
   * qua các cạnh đã có (tìm cha của `parentId`, rồi cha của cha...) - nếu
   * gặp lại `childId` giữa đường, nghĩa là `childId` đang là TỔ TIÊN của
   * `parentId` -> thêm cạnh (childId, parentId) sẽ tạo vòng lặp.
   * Bước 1 cho phép liên kết ngang hàng Ngày-Ngày / Tuần-Tuần nên độ sâu KHÔNG
   * còn bị chặn cứng ở 4 tầng - vẫn an toàn vì `visited` đảm bảo mỗi node chỉ
   * duyệt 1 lần (luôn dừng, kể cả khi dữ liệu cũ lỡ có vòng); chuỗi thực tế
   * ngắn nên duyệt bằng vòng lặp thay vì CTE đệ quy là đủ nhanh.
   */
  private async wouldCreateCycle(childId: number, parentId: number): Promise<boolean> {
    let frontier = [parentId];
    const visited = new Set<number>([parentId]);

    while (frontier.length > 0) {
      const links = await this.linkRepo.find({ where: { childTaskId: In(frontier) } });
      const nextFrontier: number[] = [];

      for (const link of links) {
        if (link.parentTaskId === childId) {
          return true;
        }
        if (!visited.has(link.parentTaskId)) {
          visited.add(link.parentTaskId);
          nextFrontier.push(link.parentTaskId);
        }
      }

      frontier = nextFrontier;
    }

    return false;
  }

  /**
   * Gán `parentTaskId` (dto) làm cha của `childId` (:id path) - validate rank
   * qua `canLinkAsParent()` (PLAN mục 2.2 bước 1, đã mở thêm Ngày-Ngày/Tuần-Tuần), chống trùng cạnh (bước 3), chống chu trình (bước 2).
   * Phase 5: kiểm tra thêm `assertEditableWhenLocked()` trên Task CON (`:id`
   * path - phía đang bị PATCH) - Task cha bị khoá không chặn (không phải
   * Task đang được sửa trực tiếp qua route này).
   */
  async addLink(
    childId: number,
    dto: CreatePeriodicTaskLinkDto,
    user: RequestingUser,
    scope?: string | null,
  ): Promise<PeriodicTaskLink> {
    const parentId = dto.parentTaskId;

    if (childId === parentId) {
      throw new BadRequestException('Không thể gán 1 Công việc làm cha của chính nó');
    }

    // "1 cổng gác" - cả 2 đầu cạnh đều phải nằm trong phạm vi scope người gọi
    // được xem, nếu không sẽ tự 404 ở đây trước khi chạm bước rank/cycle.
    // [AGENT] OLD CODE (giữ lại để rollback): findOne() cho cả child và parent (đủ quan hệ User) - chỉ đọc isLocked/periodType.
    // [PERF] bản nhẹ, vẫn TUẦN TỰ (child trước) để thứ tự lỗi 404 giữ nguyên như cũ.
    const child = await this.tasksService.findForChecklist(childId, user.id, user.role, scope);
    const parent = await this.tasksService.findForChecklist(parentId, user.id, user.role, scope);
    await this.tasksService.assertEditableWhenLocked(child, user);

    if (!canLinkAsParent(parent.periodType, child.periodType)) {
      throw new BadRequestException(
        `Công việc cha (kỳ "${parent.periodType}") phải có kỳ hạn LỚN HƠN Công việc con (kỳ "${child.periodType}"), hoặc cùng kỳ nếu là Ngày-Ngày / Tuần-Tuần - không cho phép ngược chiều hay ngang hàng các kỳ khác`,
      );
    }

    const existing = await this.linkRepo.findOne({
      where: { childTaskId: childId, parentTaskId: parentId },
    });
    if (existing) {
      throw new BadRequestException('Liên kết này đã tồn tại');
    }

    if (await this.wouldCreateCycle(childId, parentId)) {
      throw new BadRequestException(
        'Không thể tạo liên kết này vì sẽ tạo thành vòng lặp (cycle) trong quan hệ cha-con',
      );
    }

    const link = this.linkRepo.create({
      childTaskId: childId,
      parentTaskId: parentId,
      createdById: user.id,
    });
    let saved: PeriodicTaskLink;
    try {
      saved = await this.linkRepo.save(link);
    } catch (err) {
      // C-TASK-4: 2 request song song cùng cạnh -> UNIQUE(child,parent) chặn request sau (trước đây 500).
      if (isDuplicateEntryError(err)) throw new BadRequestException('Liên kết này đã tồn tại');
      throw err;
    }

    // C-TASK-5: kiểm tra vòng lặp ở trên và INSERT không nằm trong 1 khoá -> 2 request NGƯỢC CHIỀU chạy song song
    // (A làm cha B, B làm cha A - vd 2 người cùng mở TaskLinksModal) đều qua kiểm tra rồi cùng INSERT => DAG có vòng
    // (rollup/chuỗi liên kết đi vòng). Kiểm tra LẠI sau khi đã ghi: cạnh vừa thêm không tự làm BFS báo nhầm (BFS dừng
    // ngay khi gặp `childId` là cha), nên còn thấy đường parent -> ... -> child tức là đã có vòng -> gỡ chính cạnh này.
    if (await this.wouldCreateCycle(childId, parentId)) {
      await this.linkRepo.delete({ id: saved.id });
      throw new BadRequestException(
        'Không thể tạo liên kết này vì sẽ tạo thành vòng lặp (cycle) trong quan hệ cha-con',
      );
    }

    // Phase 7 (PLAN mục 2.6): audit log gắn vào Task CON (`childId`, phía
    // `:id` path đang được PATCH liên kết) - Task cha không đổi dữ liệu của
    // chính nó nên không cần log thêm 1 dòng phía cha.
    //
    // ⚠️ FIX BUG THẬT (đợt rà soát toàn bộ audit log - cùng lớp bug
    // `positionId`): trước đây log thẳng `parentTaskId` (số thô) - `parent`
    // đã được fetch đầy đủ ở trên (bắt buộc phải tồn tại để validate rank),
    // dùng lại tiêu đề của nó thay vì để lộ ID vô nghĩa.
    // Dùng key `name` (không phải `title`) cho object con - `AuditDiffViewer`
    // (generic object handling) chỉ nhận diện `.name`/`.code`, xem
    // `formatValue()`.
    this.auditService.logActionAsync(childId, user.id, PeriodicTaskAuditAction.PARENT_LINKED, null, {
      parentTask: { id: parent.id, name: parent.title },
    });
    this.notifyParentLink('task.parent_linked', child, parent.title, user.id);

    return saved;
  }

  async removeLink(
    childId: number,
    parentId: number,
    user: RequestingUser,
    scope?: string | null,
  ): Promise<{ deleted: true }> {
    // [AGENT] OLD CODE (giữ lại để rollback): const child = await this.tasksService.findOne(childId, user.id, user.role, scope);
    const child = await this.tasksService.findForChecklist(childId, user.id, user.role, scope);
    await this.tasksService.assertEditableWhenLocked(child, user);

    const existing = await this.linkRepo.findOne({
      where: { childTaskId: childId, parentTaskId: parentId },
    });
    if (!existing) {
      throw new NotFoundException('Không tìm thấy liên kết này');
    }

    await this.linkRepo.remove(existing);

    // ⚠️ FIX BUG THẬT (xem chú thích ở `addLink()`): resolve tiêu đề Task cha
    // thay vì log raw `parentTaskId`.
    const parentTask = await this.taskRepo.findOne({ where: { id: parentId }, select: ['id', 'title'] });
    this.auditService.logActionAsync(childId, user.id, PeriodicTaskAuditAction.PARENT_UNLINKED, {
      parentTask: { id: parentId, name: parentTask?.title ?? null },
    });
    this.notifyParentLink('task.parent_unlinked', child, parentTask?.title ?? null, user.id);

    return { deleted: true };
  }

  /** Liên kết / gỡ Task CON khỏi Task cha -> báo người phụ trách (+ người giám sát) của Task con. Chạy nền. */
  private notifyParentLink(
    type: 'task.parent_linked' | 'task.parent_unlinked',
    child: { id: number; title: string; primaryAssigneeId: number | null },
    parentTitle: string | null,
    actorId: number,
  ): void {
    void this.tasksService.notifyTaskSafely(type, async () => {
      this.tasksService.emitTaskNotification({
        type,
        actorId,
        entity: { type: 'periodic_task', id: child.id },
        entityName: child.title,
        recipients: {
          task: {
            primaryAssigneeId: child.primaryAssigneeId,
            secondaryAssigneeIds: await this.tasksService.getSecondaryAssigneeIds(child.id),
          },
        },
        params: parentTitle ? { parentName: parentTitle } : undefined,
      });
    });
  }

  async getChildren(
    taskId: number,
    userId: number,
    userRole: string,
    scope?: string | null,
  ): Promise<PeriodicTask[]> {
    // [AGENT] OLD CODE (giữ lại để rollback): await this.tasksService.findOne(taskId, userId, userRole, scope);
    await this.tasksService.assertCanView(taskId, userId, userRole, scope);

    const rows = await this.taskRepo
      .createQueryBuilder('task')
      .withDeleted() // trước các join: giữ tên User đã xoá mềm; Task xoá mềm vẫn bị loại ở `where`
      .leftJoinAndSelect('task.status', 'status')
      // [PERF 14B-4] primaryAssignee chỉ id/name (FE chỉ đọc name). OLD CODE: .leftJoinAndSelect('task.primaryAssignee', 'primaryAssignee')
      .leftJoin('task.primaryAssignee', 'primaryAssignee')
      .addSelect(['primaryAssignee.id', 'primaryAssignee.name', 'primaryAssignee.deletedAt'])
      .leftJoinAndSelect('task.department', 'department')
      .innerJoin('periodic_task_links', 'link', 'link.child_task_id = task.id')
      .where('link.parent_task_id = :taskId', { taskId })
      .andWhere('task.deletedAt IS NULL')
      .orderBy('task.periodStartDate', 'DESC')
      .getMany();
    markDeletedAssignees(rows);
    return rows;
  }

  /**
   * getChildrenChecklist - tích hợp Task con vào chung Checklist của Task
   * cha: mỗi Task con TRỰC TIẾP (không đệ quy, đúng phạm vi `getChildren()`/
   * `getRollup()`) trở thành 1 "dòng checklist ảo" (`LinkedChildChecklistEntry`)
   * - tính LIVE mỗi lần gọi, KHÔNG lưu bản ghi riêng ở bảng nào (mirror đúng
   * nguyên tắc "không denormalize" đã dùng ở `getRollup()`).
   *
   * `isDone` = `status.isDoneState` của CHÍNH Task con tại thời điểm gọi -
   * Task con đổi sang trạng thái có `isDoneState=true` (Admin tự cấu hình
   * danh mục trạng thái, KHÔNG hardcode 1 status cụ thể) thì dòng ảo này TỰ
   * ĐỘNG hiện "đã tick" ngay lần fetch kế tiếp, không cần đồng bộ/ghi đè thủ
   * công ở đâu cả - loại bỏ hẳn lớp bug "quên đồng bộ khi Task con đổi trạng
   * thái" mà 1 thiết kế lưu bản ghi song song (denormalized) chắc chắn sẽ có.
   *
   * ⚠️ CHỦ Ý khác `getChildren()`: có thêm `PeriodicTaskAccessHelper.
   * applyViewFilter()` lọc lại CHÍNH các Task CON theo phạm vi scope của
   * NGƯỜI GỌI (`getChildren()` hiện tại chỉ check quyền trên Task CHA qua
   * `tasksService.findOne()`, không lọc lại từng Task con - đủ an toàn cho
   * `TaskLinksModal` hiện tại vì đó là hành động chủ động "xem liên kết").
   * Ở đây dữ liệu Task con hiện NỔI BẬT ngay trong Checklist cho MỌI người
   * xem được Task cha (không cần thao tác thêm), nên ưu tiên AN TOÀN hơn
   * đồng nhất hành vi với `getChildren()` - Task con ngoài phạm vi scope của
   * người xem (dù đã link vào Task cha) sẽ KHÔNG xuất hiện trong danh sách
   * này, tránh lộ tiêu đề/trạng thái Task con ngoài phạm vi.
   */
  async getChildrenChecklist(
    taskId: number,
    userId: number,
    userRole: string,
    scope?: string | null,
  ): Promise<LinkedChildChecklistEntry[]> {
    // [AGENT] OLD CODE (giữ lại để rollback): await this.tasksService.findOne(taskId, userId, userRole, scope);
    await this.tasksService.assertCanView(taskId, userId, userRole, scope);

    const qb = this.taskRepo
      .createQueryBuilder('task')
      .leftJoinAndSelect('task.status', 'status')
      .innerJoin('periodic_task_links', 'link', 'link.child_task_id = task.id')
      .where('link.parent_task_id = :taskId', { taskId })
      .andWhere('task.deletedAt IS NULL');

    PeriodicTaskAccessHelper.applyViewFilter(qb, userId, userRole, scope);

    const children = await qb.orderBy('task.periodStartDate', 'DESC').getMany();

    return children.map((child) => ({
      childTaskId: child.id,
      title: child.title,
      isDone: child.status.isDoneState,
      status: {
        id: child.status.id,
        code: child.status.code,
        name: child.status.name,
        color: child.status.color,
      },
      periodType: child.periodType,
      periodStartDate: child.periodStartDate,
      periodEndDate: child.periodEndDate,
    }));
  }

  /**
   * getChildrenChecklistProgressBatch - đếm (done/total) Task con TRỰC TIẾP
   * của NHIỀU Task cha trong 1 query gom nhóm (dùng cho `GET /periodic-tasks`
   * để FE hiện nhãn "X/Z" trên nút Checklist mà không phải N+1 gọi từng
   * `getChildrenChecklist()`).
   *
   * Cùng quy tắc đếm với `getChildrenChecklist()`: chỉ Task con chưa xoá,
   * `isDone` = `status.is_done_state`, và LỌC LẠI theo scope người gọi
   * (`applyViewFilter`) - để số đếm ở danh sách luôn khớp số dòng người dùng
   * thật sự thấy khi mở modal Checklist. KHÔNG gọi `tasksService.findOne()`
   * từng Task cha vì caller (findAll) đã lọc scope các Task cha rồi.
   * Task cha không có Task con nào -> KHÔNG có key trong Map (caller coi = 0/0).
   */
  async getChildrenChecklistProgressBatch(
    parentTaskIds: number[],
    userId: number,
    userRole: string,
    scope?: string | null,
  ): Promise<Map<number, { done: number; total: number }>> {
    const result = new Map<number, { done: number; total: number }>();
    if (parentTaskIds.length === 0) return result;

    const qb = this.taskRepo
      .createQueryBuilder('task')
      .innerJoin('task.status', 'status')
      .innerJoin('periodic_task_links', 'link', 'link.child_task_id = task.id')
      .select('link.parent_task_id', 'parentId')
      .addSelect('COUNT(task.id)', 'total')
      .addSelect('SUM(CASE WHEN status.is_done_state = 1 THEN 1 ELSE 0 END)', 'done')
      .where('link.parent_task_id IN (:...parentTaskIds)', { parentTaskIds })
      .andWhere('task.deletedAt IS NULL');

    PeriodicTaskAccessHelper.applyViewFilter(qb, userId, userRole, scope);

    const rows = await qb.groupBy('link.parent_task_id').getRawMany<{
      parentId: number | string;
      total: number | string;
      done: number | string | null;
    }>();

    for (const row of rows) {
      result.set(Number(row.parentId), { done: Number(row.done ?? 0), total: Number(row.total) });
    }
    return result;
  }

  /**
   * getChildrenChecklistPage - bản PHÂN TRANG SERVER-SIDE của `getChildrenChecklist()`
   * cho modal Checklist (tối đa 10 dòng/trang). Cùng quy tắc: chỉ Task con TRỰC
   * TIẾP chưa xoá, lọc lại theo scope người gọi, `isDone` = `status.isDoneState`.
   * `total`/`done` lấy từ `getChildrenChecklistProgressBatch()` (1 query gom nhóm,
   * cùng bộ lọc scope) nên khớp số dòng thật; trang dữ liệu chạy song song.
   * Cổng gác dùng `assertCanView()` (nhẹ) thay vì `findOne()`.
   */
  async getChildrenChecklistPage(
    taskId: number,
    page: number,
    limit: number,
    userId: number,
    userRole: string,
    scope?: string | null,
  ) {
    await this.tasksService.assertCanView(taskId, userId, userRole, scope);

    const qb = this.taskRepo
      .createQueryBuilder('task')
      .leftJoinAndSelect('task.status', 'status')
      .innerJoin('periodic_task_links', 'link', 'link.child_task_id = task.id')
      .where('link.parent_task_id = :taskId', { taskId })
      .andWhere('task.deletedAt IS NULL');
    PeriodicTaskAccessHelper.applyViewFilter(qb, userId, userRole, scope);

    const [progress, children] = await Promise.all([
      this.getChildrenChecklistProgressBatch([taskId], userId, userRole, scope),
      qb
        .orderBy('task.periodStartDate', 'DESC')
        .addOrderBy('task.id', 'DESC')
        .offset((page - 1) * limit)
        .limit(limit)
        .getMany(),
    ]);

    const summary = progress.get(taskId) ?? { done: 0, total: 0 };
    const data: LinkedChildChecklistEntry[] = children.map((child) => ({
      childTaskId: child.id,
      title: child.title,
      isDone: child.status.isDoneState,
      status: {
        id: child.status.id,
        code: child.status.code,
        name: child.status.name,
        color: child.status.color,
      },
      periodType: child.periodType,
      periodStartDate: child.periodStartDate,
      periodEndDate: child.periodEndDate,
    }));

    return {
      data,
      total: summary.total,
      done: summary.done,
      page,
      limit,
      totalPages: Math.ceil(summary.total / limit),
    };
  }

  async getParents(
    taskId: number,
    userId: number,
    userRole: string,
    scope?: string | null,
  ): Promise<PeriodicTask[]> {
    // [AGENT] OLD CODE (giữ lại để rollback): await this.tasksService.findOne(taskId, userId, userRole, scope);
    await this.tasksService.assertCanView(taskId, userId, userRole, scope);

    const rows = await this.taskRepo
      .createQueryBuilder('task')
      .withDeleted() // trước các join: giữ tên User đã xoá mềm; Task xoá mềm vẫn bị loại ở `where`
      .leftJoinAndSelect('task.status', 'status')
      // [PERF 14B-4] primaryAssignee chỉ id/name (FE chỉ đọc name). OLD CODE: .leftJoinAndSelect('task.primaryAssignee', 'primaryAssignee')
      .leftJoin('task.primaryAssignee', 'primaryAssignee')
      .addSelect(['primaryAssignee.id', 'primaryAssignee.name', 'primaryAssignee.deletedAt'])
      .leftJoinAndSelect('task.department', 'department')
      .innerJoin('periodic_task_links', 'link', 'link.parent_task_id = task.id')
      .where('link.child_task_id = :taskId', { taskId })
      .andWhere('task.deletedAt IS NULL')
      .orderBy('task.periodStartDate', 'DESC')
      .getMany();
    markDeletedAssignees(rows);
    return rows;
  }

  /**
   * getLinksAmong - Phase 8 (PLAN mục Phase 8): trả về TOÀN BỘ cạnh cha-con
   * mà CẢ 2 đầu đều nằm trong `taskIds` - phục vụ UI "nối/xếp hàng" các Task
   * đã liên kết ở Table/Agenda/Kanban/Calendar (FE gọi 1 LẦN cho cả danh
   * sách Task đang hiển thị, KHÔNG gọi lặp theo từng Task - tránh N+1 y hệt
   * lý do `getChildren`/`getParents` chỉ tra 1 Task/lần không phù hợp cho
   * trường hợp này).
   *
   * RBAC: KHÔNG tin `taskIds` do FE gửi lên là đã đúng phạm vi (FE có thể bị
   * sửa/giả mạo) - tự lọc lại qua `applyViewFilter()` (đúng nguyên tắc "1
   * nguồn áp filter duy nhất") để lấy tập ID THẬT SỰ nằm trong phạm vi xem
   * của người gọi, rồi chỉ truy vấn cạnh trong tập đã lọc đó - Task ngoài
   * phạm vi (dù ID có được truyền lên) sẽ không bao giờ lộ ra trong kết quả,
   * kể cả gián tiếp qua việc "có cạnh nối tới ID X" (không leak sự tồn tại).
   */
  async getLinksAmong(
    taskIds: number[],
    userId: number,
    userRole: string,
    scope?: string | null,
    expand = false,
  ): Promise<{ edges: Array<{ parentTaskId: number; childTaskId: number }>; nodes?: LinkChainNode[] }> {
    if (taskIds.length === 0) return expand ? { edges: [], nodes: [] } : { edges: [] };

    // Lọc lại phạm vi xem cho 1 tập ID (không tin ID do FE gửi) - dùng chung cho cả vòng mở rộng.
    const filterVisible = async (ids: number[]): Promise<number[]> => {
      if (ids.length === 0) return [];
      const qb = this.taskRepo
        .createQueryBuilder('task')
        .select('task.id', 'id')
        .where('task.id IN (:...taskIds)', { taskIds: ids })
        .andWhere('task.deletedAt IS NULL');
      PeriodicTaskAccessHelper.applyViewFilter(qb, userId, userRole, scope);
      const rows: Array<{ id: number }> = await qb.getRawMany();
      return rows.map((r) => r.id);
    };

    const initialVisible = await filterVisible(taskIds);
    if (initialVisible.length === 0) return expand ? { edges: [], nodes: [] } : { edges: [] };

    if (!expand) {
      // Cả 2 điều kiện `In()` đều bắt buộc (AND mặc định của `.find()`) - cạnh
      // chỉ được trả về khi CẢ child LẪN parent đều thuộc `initialVisible`.
      const links = await this.linkRepo.find({
        where: { childTaskId: In(initialVisible), parentTaskId: In(initialVisible) },
      });
      return { edges: links.map((l) => ({ parentTaskId: l.parentTaskId, childTaskId: l.childTaskId })) };
    }

    // ---- expand: đi theo cạnh (BFS) tới Task ngoài `taskIds`, mỗi vòng LỌC LẠI quyền xem ----
    // Task ngoài phạm vi xem không bao giờ vào `visible` nên cạnh tới nó không lộ (kể cả sự tồn tại).
    const visible = new Set<number>(initialVisible);
    const rejected = new Set<number>(); // đã hỏi RBAC và bị loại - khỏi hỏi lại
    let frontier = [...initialVisible];
    const edgeMap = new Map<string, { parentTaskId: number; childTaskId: number }>();

    for (let depth = 0; depth < LINKS_EXPAND_MAX_DEPTH && frontier.length > 0; depth++) {
      const [asChild, asParent] = await Promise.all([
        this.linkRepo.find({ where: { childTaskId: In(frontier) } }),
        this.linkRepo.find({ where: { parentTaskId: In(frontier) } }),
      ]);
      const found = [...asChild, ...asParent];
      const candidates = new Set<number>();
      for (const l of found) {
        for (const id of [l.parentTaskId, l.childTaskId]) {
          if (!visible.has(id) && !rejected.has(id)) candidates.add(id);
        }
      }
      const allowed = await filterVisible([...candidates].slice(0, Math.max(0, LINKS_EXPAND_MAX_NODES - visible.size)));
      const allowedSet = new Set(allowed);
      for (const id of candidates) if (!allowedSet.has(id)) rejected.add(id);
      for (const id of allowed) visible.add(id);

      for (const l of found) {
        if (visible.has(l.parentTaskId) && visible.has(l.childTaskId)) {
          edgeMap.set(`${l.parentTaskId}-${l.childTaskId}`, { parentTaskId: l.parentTaskId, childTaskId: l.childTaskId });
        }
      }
      if (visible.size >= LINKS_EXPAND_MAX_NODES) break;
      frontier = allowed;
    }

    // Thông tin gọn của Task NGOÀI `taskIds` (FE đã có dữ liệu của Task trong `taskIds`).
    const requested = new Set(taskIds);
    const extraIds = [...visible].filter((id) => !requested.has(id));
    let nodes: LinkChainNode[] = [];
    if (extraIds.length > 0) {
      const rows = await this.taskRepo.find({
        where: { id: In(extraIds) },
        relations: ['primaryAssignee'],
      });
      nodes = rows.map((t) => ({
        id: t.id,
        title: t.title,
        periodType: t.periodType,
        periodStartDate: t.periodStartDate as unknown as string,
        primaryAssignee: t.primaryAssignee ? { id: t.primaryAssignee.id, name: t.primaryAssignee.name } : null,
      }));
    }

    return { edges: [...edgeMap.values()], nodes };
  }

  /**
   * % hoàn thành LIVE (PLAN mục 2.3) - chỉ đếm con TRỰC TIẾP, không đệ quy
   * cộng dồn xuyên nhiều tầng. `percent = null` khi `totalChildren = 0` (FE
   * tự hiển thị "chưa có việc con" thay vì "0%" gây hiểu nhầm).
   */
  async getRollup(
    taskId: number,
    userId: number,
    userRole: string,
    scope?: string | null,
  ): Promise<{ totalChildren: number; doneChildren: number; percent: number | null }> {
    // [AGENT] OLD CODE (giữ lại để rollback): await this.tasksService.findOne(taskId, userId, userRole, scope);
    await this.tasksService.assertCanView(taskId, userId, userRole, scope);

    const rows: Array<{ total_children: string; done_children: string }> = await this.linkRepo.manager.query(
      `SELECT
         COUNT(*) AS total_children,
         SUM(CASE WHEN s.is_done_state = 1 THEN 1 ELSE 0 END) AS done_children
       FROM periodic_task_links l
       JOIN periodic_tasks t ON t.id = l.child_task_id AND t.deleted_at IS NULL
       JOIN periodic_task_statuses s ON s.id = t.status_id
       WHERE l.parent_task_id = ?
         AND s.is_excluded_from_rollup = 0`,
      [taskId],
    );

    const totalChildren = Number(rows[0]?.total_children ?? 0);
    const doneChildren = Number(rows[0]?.done_children ?? 0);
    const percent = totalChildren > 0 ? Math.round((doneChildren / totalChildren) * 10000) / 100 : null;

    return { totalChildren, doneChildren, percent };
  }
}
