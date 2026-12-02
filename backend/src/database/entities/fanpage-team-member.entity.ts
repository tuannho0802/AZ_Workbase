import {
  CreateDateColumn,
  Entity,
  Index,
  JoinColumn,
  ManyToOne,
  PrimaryColumn,
} from 'typeorm';
import { FanpageTeam } from './fanpage-team.entity';
import { User } from './user.entity';

/** 1 nhân sự trong 1 Team Fanpage. Mỗi người chỉ ở 1 team (UNIQUE `user_id`). */
@Entity('fanpage_team_members')
@Index('UQ_fanpage_team_members_user', ['userId'], { unique: true })
export class FanpageTeamMember {
  @PrimaryColumn({ name: 'team_id', type: 'int' })
  teamId: number;

  @PrimaryColumn({ name: 'user_id', type: 'int' })
  userId: number;

  @ManyToOne(() => FanpageTeam, (t) => t.members, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'team_id',
    foreignKeyConstraintName: 'FK_fanpage_team_members_team',
  })
  team: FanpageTeam;

  @ManyToOne(() => User, { onDelete: 'CASCADE' })
  @JoinColumn({
    name: 'user_id',
    foreignKeyConstraintName: 'FK_fanpage_team_members_user',
  })
  user: User;

  @CreateDateColumn({ name: 'created_at' })
  createdAt: Date;
}
