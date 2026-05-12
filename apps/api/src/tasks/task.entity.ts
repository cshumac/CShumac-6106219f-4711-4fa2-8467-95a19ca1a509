import type {
  Task as TaskShape,
  TaskPriority,
  TaskStatus,
} from '@turbo-vets-init/data';
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from 'typeorm';

@Entity({ name: 'tasks' })
export class Task implements TaskShape {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Column({ type: 'varchar' })
  title!: string;

  @Column({ type: 'text', nullable: true })
  description!: string | null;

  @Column({ type: 'varchar', nullable: true })
  category!: string | null;

  @Column({ type: 'varchar', nullable: true })
  priority!: TaskPriority | null;

  @Column({ type: 'simple-json' })
  tags!: string[];

  @Column({ type: 'integer', name: 'estimated_effort', nullable: true })
  estimatedEffort!: number | null;

  @Column({ type: 'varchar' })
  status!: TaskStatus;

  @Column({ type: 'varchar', name: 'assignee_id', nullable: true })
  assigneeId!: string | null;

  @Index('ix_tasks_org_id')
  @Column({ type: 'varchar', name: 'org_id' })
  orgId!: string;

  @Column({ type: 'varchar', name: 'created_by_id' })
  createdById!: string;

  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;
}
