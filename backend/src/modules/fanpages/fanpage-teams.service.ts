import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectDataSource, InjectRepository } from '@nestjs/typeorm';
import { DataSource, In, Repository } from 'typeorm';
import { FanpageTeam } from '../../database/entities/fanpage-team.entity';
import { FanpageTeamMember } from '../../database/entities/fanpage-team-member.entity';
import { Fanpage } from '../../database/entities/fanpage.entity';
import { User } from '../../database/entities/user.entity';
import { AuditService } from '../audit/audit.service';
import {
  CreateFanpageTeamDto,
  UpdateFanpageTeamDto,
} from './dto/fanpage-team.dto';
import { teamsLeftEmpty } from './helpers/fanpage-teams.helper';

const isDuplicateKey = (err: unknown): boolean =>
  typeof err === 'object' &&
  err !== null &&
  ((err as { code?: string }).code === 'ER_DUP_ENTRY' ||
    (err as { errno?: number }).errno === 1062);

/**
 * Bấm đúp / 2 người lưu cùng lúc: cả 2 qua được kiểm tra trước (tên trống, người chưa ở team khác) nhưng UNIQUE(name) /
 * UNIQUE(user_id) chặn người sau -> trả 409 dễ hiểu thay vì 500.
 */
const TEAM_CONFLICT_MESSAGE =
  'Team vừa được người khác thay đổi (trùng tên hoặc nhân sự vừa được phân vào team khác) - tải lại rồi thử lại.';

export interface FanpageTeamView {
  id: number;
  name: string;
  color: string;
  sortOrder: number;
  members: Array<{ id: number; name: string; employeeCode: string | null }>;
  /** Số Page (chưa lưu trữ) có người phụ trách CHÍNH thuộc team. */
  pageCount: number;
}

export interface TeamChip {
  id: number;
  name: string;
  color: string;
}

/**
 * Team nhân sự Fanpage (Team A, B, C...). Mỗi người chỉ ở 1 team; mỗi team cần ≥ 1 người.
 * Page thuộc team của người phụ trách CHÍNH. Xem: `fanpages.view`; sửa: `fanpage_teams.manage` (mặc định chỉ Admin).
 */
@Injectable()
export class FanpageTeamsService {
  constructor(
    @InjectRepository(FanpageTeam)
    private readonly repo: Repository<FanpageTeam>,
    @InjectRepository(FanpageTeamMember)
    private readonly memberRepo: Repository<FanpageTeamMember>,
    @InjectRepository(Fanpage)
    private readonly fanpageRepo: Repository<Fanpage>,
    @InjectRepository(User)
    private readonly userRepo: Repository<User>,
    @InjectDataSource() private readonly dataSource: DataSource,
    private readonly auditService: AuditService,
  ) {}

  async list(): Promise<FanpageTeamView[]> {
    const teams = await this.repo.find({
      order: { sortOrder: 'ASC', id: 'ASC' },
    });
    const members = await this.memberRepo
      .createQueryBuilder('m')
      .innerJoin('m.user', 'u')
      .select([
        'm.teamId AS teamId',
        'u.id AS id',
        'u.name AS name',
        'u.employee_code AS employeeCode',
      ])
      .orderBy('u.name', 'ASC')
      .getRawMany<{
        teamId: number | string;
        id: number | string;
        name: string;
        employeeCode: string | null;
      }>();
    const counts = await this.fanpageRepo
      .createQueryBuilder('f')
      .innerJoin(FanpageTeamMember, 'm', 'm.user_id = f.owner_id')
      .select('m.team_id', 'teamId')
      .addSelect('COUNT(*)', 'c')
      .where('f.archived_at IS NULL')
      .groupBy('m.team_id')
      .getRawMany<{ teamId: number | string; c: number | string }>();
    const countOf = new Map(counts.map((c) => [Number(c.teamId), Number(c.c)]));
    return teams.map((t) => ({
      id: t.id,
      name: t.name,
      color: t.color,
      sortOrder: t.sortOrder,
      members: members
        .filter((m) => Number(m.teamId) === t.id)
        .map((m) => ({
          id: Number(m.id),
          name: m.name,
          employeeCode: m.employeeCode ?? null,
        })),
      pageCount: countOf.get(t.id) ?? 0,
    }));
  }

  /**
   * Số Page (chưa lưu trữ) mà mỗi người đang là người phụ trách CHÍNH (`fanpages.owner_id`).
   * Chỉ những người này mới được phân vào team (người không phụ trách chính Page nào không ảnh hưởng thống kê team).
   */
  private async primaryOwnerPageCounts(): Promise<Map<number, number>> {
    const rows = await this.fanpageRepo
      .createQueryBuilder('f')
      .select('f.owner_id', 'userId')
      .addSelect('COUNT(*)', 'c')
      .where('f.archived_at IS NULL')
      .andWhere('f.owner_id IS NOT NULL')
      .groupBy('f.owner_id')
      .getRawMany<{ userId: number | string; c: number | string }>();
    return new Map(rows.map((r) => [Number(r.userId), Number(r.c)]));
  }

  /**
   * Nhân sự để chọn vào team: CHỈ người đang hoạt động và là người phụ trách CHÍNH của ít nhất 1 Page (chưa lưu trữ),
   * kèm số Page + team hiện tại. Thành viên hiện có của các team vẫn được trả (cờ `ownsPage=false`) để ô chọn hiển thị đúng
   * tên dù họ không còn phụ trách chính Page nào. Chỉ người có `fanpage_teams.manage`.
   */
  async userOptions() {
    const [counts, members] = await Promise.all([
      this.primaryOwnerPageCounts(),
      this.memberRepo.find(),
    ]);
    const teamOf = new Map(members.map((m) => [m.userId, m.teamId]));
    const ids = [...new Set([...counts.keys(), ...teamOf.keys()])];
    if (!ids.length) return [];
    const users = await this.userRepo.find({
      where: { id: In(ids), isActive: true },
      select: ['id', 'name', 'employeeCode'],
      order: { name: 'ASC' },
    });
    return users.map((u) => ({
      id: u.id,
      name: u.name,
      employeeCode: u.employeeCode ?? null,
      teamId: teamOf.get(u.id) ?? null,
      pageCount: counts.get(u.id) ?? 0,
      ownsPage: (counts.get(u.id) ?? 0) > 0,
    }));
  }

  /** userId -> team (chip) để gắn vào danh sách Page. */
  async teamByUser(): Promise<Map<number, TeamChip>> {
    const rows = await this.memberRepo.find({ relations: { team: true } });
    return new Map(
      rows.map((m) => [
        m.userId,
        { id: m.team.id, name: m.team.name, color: m.team.color },
      ]),
    );
  }

  async create(
    dto: CreateFanpageTeamDto,
    callerId: number,
  ): Promise<FanpageTeamView> {
    const name = dto.name.trim();
    await this.assertNameFree(name);
    const id = await this.dataSource
      .transaction(async (em) => {
        const saved = await em.getRepository(FanpageTeam).save(
          em.getRepository(FanpageTeam).create({
            name,
            color: dto.color ?? '#1677ff',
            sortOrder: dto.sortOrder ?? 0,
          }),
        );
        await this.replaceMembers(
          em.getRepository(FanpageTeamMember),
          saved.id,
          dto.memberIds,
        );
        return saved.id;
      })
      .catch((err: unknown) => {
        if (isDuplicateKey(err))
          throw new ConflictException(TEAM_CONFLICT_MESSAGE);
        throw err;
      });
    this.auditService.logActionAsync(
      callerId,
      'CREATE_FANPAGE_TEAM',
      'fanpage_team',
      id,
      null,
      { name, memberIds: dto.memberIds },
    );
    return this.view(id);
  }

  async update(
    id: number,
    dto: UpdateFanpageTeamDto,
    callerId: number,
  ): Promise<FanpageTeamView> {
    const team = await this.load(id);
    const before = {
      name: team.name,
      color: team.color,
      sortOrder: team.sortOrder,
      memberIds: (await this.memberRepo.find({ where: { teamId: id } })).map(
        (m) => m.userId,
      ),
    };
    if (dto.name !== undefined && dto.name.trim() !== team.name) {
      await this.assertNameFree(dto.name.trim(), id);
      team.name = dto.name.trim();
    }
    if (dto.color !== undefined) team.color = dto.color;
    if (dto.sortOrder !== undefined) team.sortOrder = dto.sortOrder;
    await this.dataSource
      .transaction(async (em) => {
        await em.getRepository(FanpageTeam).save(team);
        if (dto.memberIds)
          await this.replaceMembers(
            em.getRepository(FanpageTeamMember),
            id,
            dto.memberIds,
          );
      })
      .catch((err: unknown) => {
        if (isDuplicateKey(err))
          throw new ConflictException(TEAM_CONFLICT_MESSAGE);
        throw err;
      });
    this.auditService.logActionAsync(
      callerId,
      'UPDATE_FANPAGE_TEAM',
      'fanpage_team',
      id,
      before,
      {
        name: team.name,
        color: team.color,
        sortOrder: team.sortOrder,
        memberIds: dto.memberIds ?? before.memberIds,
      },
    );
    return this.view(id);
  }

  /** Xoá team: nhân sự của team thành "chưa có team" (Page của họ vào nhóm "Chưa có team" ở thống kê). */
  async remove(id: number, callerId: number): Promise<{ deleted: true }> {
    const team = await this.load(id);
    const memberIds = (
      await this.memberRepo.find({ where: { teamId: id } })
    ).map((m) => m.userId);
    await this.repo.delete(id);
    this.auditService.logActionAsync(
      callerId,
      'DELETE_FANPAGE_TEAM',
      'fanpage_team',
      id,
      { name: team.name, memberIds },
      null,
    );
    return { deleted: true };
  }

  // ───────────── Nội bộ ─────────────

  /**
   * Thay toàn bộ nhân sự của team. Người đang ở team khác được CHUYỂN sang (mỗi người 1 team), nhưng không được làm
   * team khác trống (mỗi team cần ≥ 1 người). Người không tồn tại / đã nghỉ -> 400.
   */
  private async replaceMembers(
    repo: Repository<FanpageTeamMember>,
    teamId: number,
    memberIds: number[],
  ): Promise<void> {
    const ids = [...new Set(memberIds)];
    if (!ids.length)
      throw new BadRequestException('Mỗi team cần ít nhất 1 nhân sự');
    const users = await this.userRepo.find({
      where: { id: In(ids), isActive: true },
      select: ['id'],
    });
    const missing = ids.filter((id) => !users.some((u) => u.id === id));
    if (missing.length)
      throw new BadRequestException(
        `Nhân sự không tồn tại hoặc đã nghỉ: id ${missing.join(', ')}`,
      );

    const current = await repo.find();
    // Người MỚI vào team phải đang phụ trách chính ít nhất 1 Page; người đã ở chính team này được giữ lại.
    const counts = await this.primaryOwnerPageCounts();
    const notOwner = ids.filter(
      (id) =>
        !counts.has(id) &&
        !current.some((m) => m.teamId === teamId && m.userId === id),
    );
    if (notOwner.length) {
      const names = (
        await this.userRepo.find({
          where: { id: In(notOwner) },
          select: ['name'],
        })
      ).map((u) => u.name);
      throw new BadRequestException(
        `${names.join(', ')} không phụ trách chính Page nào nên không phân vào team được.`,
      );
    }
    const empty = teamsLeftEmpty(current, teamId, ids);
    if (empty.length) {
      const names = (
        await this.repo.find({ where: { id: In(empty) }, select: ['name'] })
      ).map((t) => t.name);
      throw new BadRequestException(
        `${names.join(', ')} sẽ không còn nhân sự nào (mỗi team cần ít nhất 1 người). Thêm người khác cho team đó trước.`,
      );
    }
    await repo.delete({ teamId });
    await repo.delete({ userId: In(ids) });
    await repo.insert(ids.map((userId) => ({ teamId, userId })));
  }

  private async view(id: number): Promise<FanpageTeamView> {
    const t = (await this.list()).find((x) => x.id === id);
    if (!t) throw new NotFoundException('Không tìm thấy team');
    return t;
  }

  private async load(id: number): Promise<FanpageTeam> {
    const t = await this.repo.findOne({ where: { id } });
    if (!t) throw new NotFoundException('Không tìm thấy team');
    return t;
  }

  private async assertNameFree(name: string, exceptId?: number): Promise<void> {
    const dup = await this.repo.findOne({ where: { name } });
    if (dup && dup.id !== exceptId)
      throw new ConflictException(`Đã có team tên "${name}"`);
  }
}
