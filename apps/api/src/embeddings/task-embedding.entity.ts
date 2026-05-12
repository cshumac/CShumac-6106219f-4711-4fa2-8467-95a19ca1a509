import type { Role } from '@turbo-vets-init/data';
import {
  Column,
  Entity,
  Index,
  PrimaryColumn,
  UpdateDateColumn,
} from 'typeorm';

/**
 * Persisted mirror of one row in the in-memory vector store.
 *
 * `taskId` is the PK (1:1 with `tasks`). On every successful task write
 * `EmbeddingIndexService.indexTask` upserts here AND in the in-memory
 * mirror so retrieval stays fast (cosine sort over an in-memory map) and
 * a process restart doesn't lose the index — `DbBackedVectorStore`
 * hydrates the mirror from this table on `OnModuleInit`.
 */
@Entity({ name: 'task_embeddings' })
export class TaskEmbedding {
  @PrimaryColumn({ name: 'task_id', type: 'varchar' })
  taskId!: string;

  @Index('ix_task_embeddings_org_id')
  @Column({ name: 'org_id', type: 'varchar' })
  orgId!: string;

  @Column({ type: 'varchar' })
  role!: Role;

  @Column({ type: 'varchar', name: 'assignee_id', nullable: true })
  assigneeId!: string | null;

  @Column({ type: 'simple-json' })
  vector!: number[];

  @UpdateDateColumn({ name: 'updated_at' })
  updatedAt!: Date;
}
