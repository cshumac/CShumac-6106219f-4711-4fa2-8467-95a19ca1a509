import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { TypeOrmModule, getRepositoryToken } from '@nestjs/typeorm';
import type { Repository } from 'typeorm';
import { TaskEmbedding } from '../embeddings/task-embedding.entity';
import { Organization } from '../orgs/organization.entity';
import { User } from '../users/user.entity';
import { Task } from './task.entity';
import { TaskController } from './task.controller';
import { TaskService } from './task.service';
import { TasksModule } from './tasks.module';

describe('TasksModule', () => {
  it('boots with TypeOrmModule.forFeature([Task]) and provides TaskService + TaskController + Task repo', async () => {
    process.env.JWT_SECRET = 'tasks-module-test-secret';
    process.env.JWT_EXPIRES_IN = '24h';

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        TypeOrmModule.forRoot({
          type: 'better-sqlite3',
          database: ':memory:',
          entities: [Task, User, Organization, TaskEmbedding],
          synchronize: true,
        }),
        TasksModule,
      ],
    }).compile();
    await moduleRef.init();

    expect(moduleRef.get(TaskService)).toBeInstanceOf(TaskService);
    expect(moduleRef.get(TaskController)).toBeInstanceOf(TaskController);
    const repo = moduleRef.get<Repository<Task>>(getRepositoryToken(Task));
    expect(typeof repo.find).toBe('function');

    await moduleRef.close();
  });
});
