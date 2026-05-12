import { Logger, ValidationPipe } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { getRepositoryToken } from '@nestjs/typeorm';
import { EmbeddingIndexService } from '@turbo-vets-init/ai';
import { json, urlencoded } from 'express';
import type { Repository } from 'typeorm';
import { AppModule } from './app/app.module';
import { AuditLog } from './audit/audit-log.entity';
import { Organization } from './orgs/organization.entity';
import { Task } from './tasks/task.entity';
import { seedDemoCorpus } from './seed/demo-seed';
import { seedIfEmpty } from './seed/seed';
import { User } from './users/user.entity';

/**
 * Cap on parsed request body size. Set well above the largest legitimate
 * payload (chat 2000-char messages ~ 4KB UTF-8, task descriptions are
 * field-capped at `MAX_TASK_DESCRIPTION_LENGTH` = 15000 chars in
 * libs/data) but below the 50KB scenario in
 * `docs/issues/10-prompt-injection-guardrails.md` §B3 #7. Express
 * returns 413 PayloadTooLarge natively when the body exceeds this
 * limit, so a 50KB chat input is rejected BEFORE any NestJS pipe or
 * controller runs. The DTO-level caps (`@MaxLength` on `message`,
 * `history[i].content`, `description`) surface a clean 400 with field
 * details for in-range-but-too-long bodies; this parser cap is the
 * second-line backstop for any field that lacks one.
 */
const BODY_PARSER_LIMIT = '16kb';

async function bootstrap() {
  // Disable Nest's built-in body parser so we can install one with a
  // tighter limit. The express `json` / `urlencoded` middlewares set
  // `req.body` for downstream handlers exactly as before.
  const app = await NestFactory.create(AppModule, { bodyParser: false });
  app.use(json({ limit: BODY_PARSER_LIMIT }));
  app.use(urlencoded({ limit: BODY_PARSER_LIMIT, extended: true }));
  app.useGlobalPipes(
    new ValidationPipe({ whitelist: true, transform: true }),
  );
  const userRepo = app.get<Repository<User>>(getRepositoryToken(User));
  const orgRepo = app.get<Repository<Organization>>(
    getRepositoryToken(Organization),
  );
  const taskRepo = app.get<Repository<Task>>(getRepositoryToken(Task));
  const auditRepo = app.get<Repository<AuditLog>>(
    getRepositoryToken(AuditLog),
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

  const port = process.env.PORT || 3000;
  const host = process.env.HOST || 'localhost';
  await app.listen(port, host);

  Logger.log(`API running on http://${host}:${port}`);
}

bootstrap();
