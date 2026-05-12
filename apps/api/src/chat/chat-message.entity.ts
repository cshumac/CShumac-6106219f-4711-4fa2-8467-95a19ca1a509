import type {
  ChatMessage as ChatMessageShape,
  ChatMessageRole,
  TaskRef,
} from '@turbo-vets-init/data';
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
} from 'typeorm';

@Entity({ name: 'chat_messages' })
export class ChatMessageEntity implements ChatMessageShape {
  @PrimaryGeneratedColumn('uuid')
  id!: string;

  @Index('ix_chat_messages_user_id')
  @Column({ type: 'varchar', name: 'user_id' })
  userId!: string;

  // Snapshot of the user's effective org at write time. History reads
  // filter by `userId AND orgId IN effectiveOrgIds(currentUser)` so a
  // user reassigned across orgs cannot read prior-org chat content.
  @Index('ix_chat_messages_org_id')
  @Column({ type: 'varchar', name: 'org_id' })
  orgId!: string;

  @Column({ type: 'varchar' })
  role!: ChatMessageRole;

  @Column({ type: 'text' })
  content!: string;

  @Column({ type: 'simple-json', nullable: true })
  sources!: TaskRef[] | null;

  @Index('ix_chat_messages_created_at')
  @CreateDateColumn({ name: 'created_at' })
  createdAt!: Date;
}
