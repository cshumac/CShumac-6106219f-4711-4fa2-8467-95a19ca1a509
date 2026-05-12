import type {
  AuditAction,
  AuditLogRecord,
} from '@turbo-vets-init/data';
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

@Entity({ name: 'audit_log' })
export class AuditLog implements AuditLogRecord {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index('ix_audit_log_actor_id')
  @Column({ type: 'varchar', name: 'actor_id', nullable: true })
  actorId!: string | null;

  @Index('ix_audit_log_action')
  @Column({ type: 'varchar' })
  action!: AuditAction;

  @Column({ type: 'varchar', name: 'resource_type', nullable: true })
  resourceType!: string | null;

  @Column({ type: 'varchar', name: 'resource_id', nullable: true })
  resourceId!: string | null;

  @Column({ type: 'simple-json', nullable: true })
  details!: Record<string, unknown> | null;

  @Index('ix_audit_log_created_at')
  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;
}
