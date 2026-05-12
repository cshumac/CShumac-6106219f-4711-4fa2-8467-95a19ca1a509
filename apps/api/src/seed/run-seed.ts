/**
 * Standalone entrypoint for the `nx run api:seed` target.
 *
 * Bootstraps a Nest application context (no HTTP listener) so the seed
 * runs against the exact same `TypeOrmModule` configuration that the
 * live API uses — same DB_PATH, same entity registry, same `synchronize`
 * semantics. This keeps the seed in lockstep with `main.ts` and avoids
 * a parallel DataSource definition that would silently drift.
 *
 * Idempotency: `seedIfEmpty` early-returns once the documented 3-user
 * world exists; `seedDemoCorpus` upserts by stable string PKs. Two
 * consecutive `nx run api:seed` calls produce identical row counts and
 * content.
 */
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { getRepositoryToken } from '@nestjs/typeorm';
import { EmbeddingIndexService } from '@turbo-vets-init/ai';
import type { Repository } from 'typeorm';
import { AppModule } from '../app/app.module';
import { AuditLog } from '../audit/audit-log.entity';
import { TaskEmbedding } from '../embeddings/task-embedding.entity';
import { Organization } from '../orgs/organization.entity';
import { Task } from '../tasks/task.entity';
import { User } from '../users/user.entity';
import { seedDemoCorpus } from './demo-seed';
import { seedIfEmpty } from './seed';

async function run(): Promise<void> {
  const app = await NestFactory.createApplicationContext(AppModule, {
    logger: ['error', 'warn', 'log'],
  });
  try {
    const userRepo = app.get<Repository<User>>(getRepositoryToken(User));
    const orgRepo = app.get<Repository<Organization>>(
      getRepositoryToken(Organization),
    );
    const taskRepo = app.get<Repository<Task>>(getRepositoryToken(Task));
    const auditRepo = app.get<Repository<AuditLog>>(
      getRepositoryToken(AuditLog),
    );
    const embeddingRepo = app.get<Repository<TaskEmbedding>>(
      getRepositoryToken(TaskEmbedding),
    );
    const embeddingIndex = app.get(EmbeddingIndexService);

    await seedIfEmpty(userRepo, orgRepo);
    await seedDemoCorpus({
      users: userRepo,
      orgs: orgRepo,
      tasks: taskRepo,
      auditLog: auditRepo,
      embeddingIndex,
    });

    const [users, orgs, tasks, audit, embeddings] = await Promise.all([
      userRepo.count(),
      orgRepo.count(),
      taskRepo.count(),
      auditRepo.count(),
      embeddingRepo.count(),
    ]);
    Logger.log(
      `Demo seed applied: ${users} users, ${orgs} orgs, ${tasks} tasks, ${audit} audit rows, ${embeddings} embeddings`,
      'api:seed',
    );
  } finally {
    await app.close();
  }
}

run().catch((err) => {
  // Surface a non-zero exit code so CI/scripts notice failures.
  console.error('[api:seed] failed:', err);
  process.exit(1);
});
