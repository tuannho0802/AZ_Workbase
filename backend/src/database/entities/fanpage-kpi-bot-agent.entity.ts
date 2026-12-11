import { Column, CreateDateColumn, Entity, PrimaryColumn, UpdateDateColumn } from 'typeorm';

/**
 * Máy chạy bot quét Facebook (bot v1.1.9 chạy được trên nhiều VPS) - xem migration CreateFanpageKpiBotAgents.
 * `agentId` do Tool tự sinh (lưu ở máy bot); `name` là tên tự đặt (vd "A4"), sửa được ở web lẫn Tool (bên sửa sau thắng).
 */
@Entity('fanpage_kpi_bot_agents')
export class FanpageKpiBotAgent {
  @PrimaryColumn({ name: 'agent_id', type: 'varchar', length: 40 })
  agentId: string;

  @Column({ type: 'varchar', length: 40, nullable: true, default: null })
  name: string | null;

  /** Lúc đổi tên gần nhất (web hoặc Tool) - bên đổi sau thắng khi đồng bộ. */
  @Column({ name: 'name_updated_at', type: 'datetime', precision: 6, nullable: true, default: null })
  nameUpdatedAt: Date | null;

  @Column({ type: 'varchar', length: 100, nullable: true, default: null })
  host: string | null;

  @Column({ type: 'varchar', length: 20, nullable: true, default: null })
  version: string | null;

  @Column({ name: 'last_seen_at', type: 'datetime', precision: 6, nullable: true, default: null })
  lastSeenAt: Date | null;

  @CreateDateColumn({ name: 'created_at', type: 'datetime', precision: 6 })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'datetime', precision: 6 })
  updatedAt: Date;
}

/** Page được gán TAY cho 1 máy bot (không có dòng = chia tự động giữa các máy đang chạy). */
@Entity('fanpage_kpi_bot_page_agents')
export class FanpageKpiBotPageAgent {
  @PrimaryColumn({ name: 'fanpage_id', type: 'int' })
  fanpageId: number;

  @Column({ name: 'agent_id', type: 'varchar', length: 40 })
  agentId: string;

  @CreateDateColumn({ name: 'created_at', type: 'datetime', precision: 6 })
  createdAt: Date;

  @UpdateDateColumn({ name: 'updated_at', type: 'datetime', precision: 6 })
  updatedAt: Date;
}
