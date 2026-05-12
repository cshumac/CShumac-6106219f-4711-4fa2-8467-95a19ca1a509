import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import { AuditLog } from '../audit/audit-log.entity';
import { AuditModule } from '../audit/audit.module';
import { LlmInteraction } from '../llm/llm-interaction.entity';
import { LlmModule } from '../llm/llm.module';
import { Organization } from '../orgs/organization.entity';
import { TaskEmbedding } from '../embeddings/task-embedding.entity';
import { EmbeddingsModule } from '../embeddings/embeddings.module';
import { OrgsModule } from '../orgs/orgs.module';
import { Task } from '../tasks/task.entity';
import { TasksModule } from '../tasks/tasks.module';
import { User } from '../users/user.entity';
import { ChatIntentService } from './chat-intent.service';
import { ChatMessageEntity } from './chat-message.entity';
import { ChatController } from './chat.controller';
import { ChatModule } from './chat.module';
import { ChatService } from './chat.service';

describe('ChatModule', () => {
  // Issue 14: ChatModule transitively imports AuthModule (via TasksModule),
  // which requires JWT_SECRET to register JwtModule. Set a dummy value
  // for the test compile so the factory does not throw.
  beforeAll(() => {
    process.env.JWT_SECRET ??= 'chat-module-spec-secret';
  });

  it('compiles with ChatService + ChatIntentService + ChatController + ChatMessageEntity wired in', async () => {
    const moduleRef = await Test.createTestingModule({
      imports: [ChatModule],
    })
      .overrideProvider(getRepositoryToken(ChatMessageEntity))
      .useValue({})
      .overrideProvider(getRepositoryToken(Task))
      .useValue({})
      .overrideProvider(getRepositoryToken(TaskEmbedding))
      .useValue({})
      .overrideProvider(getRepositoryToken(Organization))
      .useValue({})
      .overrideProvider(getRepositoryToken(AuditLog))
      .useValue({})
      // Issue 10 — ChatModule now imports LlmModule, which registers
      // the LlmInteraction TypeORM repo. Stub it so the test compiles
      // without booting a DataSource.
      .overrideProvider(getRepositoryToken(LlmInteraction))
      .useValue({})
      // Issue 14 — TasksModule transitively pulls in AuthModule which
      // registers the User repo. Stub it for the same reason as the
      // others above.
      .overrideProvider(getRepositoryToken(User))
      .useValue({})
      .compile();

    expect(moduleRef.get(ChatService)).toBeInstanceOf(ChatService);
    expect(moduleRef.get(ChatIntentService)).toBeInstanceOf(ChatIntentService);
    expect(moduleRef.get(ChatController)).toBeInstanceOf(ChatController);
  });

  it('imports the modules required for ChatService + ChatIntentService deps (embeddings, orgs, audit, llm, tasks)', () => {
    const meta =
      Reflect.getMetadata('imports', ChatModule) ?? ([] as unknown[]);
    const names = (meta as Array<{ name?: string } | unknown>).map((m) => {
      if (typeof m === 'function') return (m as { name: string }).name;
      if (m && typeof m === 'object' && 'module' in m) {
        const mod = (m as { module: { name?: string } }).module;
        return mod?.name;
      }
      return undefined;
    });
    expect(names).toEqual(
      expect.arrayContaining([
        EmbeddingsModule.name,
        OrgsModule.name,
        AuditModule.name,
        LlmModule.name,
        TasksModule.name,
      ]),
    );
  });
});
