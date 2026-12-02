import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  OneToMany,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';
import { FanpageTeamMember } from './fanpage-team-member.entity';

/**
 * Team nhân sự của Fanpage (Team A, B, C...). Page thuộc team của người phụ trách CHÍNH (`fanpages.owner_id`).
 * Mỗi team cần ít nhất 1 người (kiểm ở FanpageTeamsService). Quyền sửa: `fanpage_teams.manage` (mặc định chỉ Admin).
 */
@Entity('fanpage_teams')
@Index('UQ_fanpage_teams_name', ['name'], { unique: true })
export class FanpageTeam {
  @PrimaryGeneratedColumn()
  id: number;

  @Column({ type: 'varchar', length: 50 })
  name: string;

  @Column({ type: 'varchar', length: 20, default: '#1677ff' })
  color: string;

  @Column({ name: 'sort_order', type: 'int', default: 0 })
  sortOrder: number;

  @OneToMany(() => FanpageTeamMember, (m) => m.team)
  members: FanpageTeamMember[];

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt: Date;
}
