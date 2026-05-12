import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth/auth.module';
import { EmbeddingsModule } from '../embeddings/embeddings.module';
import { OrgsModule } from '../orgs/orgs.module';
import { User } from '../users/user.entity';
import { Task } from './task.entity';
import { TaskController } from './task.controller';
import { TaskService } from './task.service';

@Module({
  imports: [
    TypeOrmModule.forFeature([Task, User]),
    OrgsModule, // exports OrgLookupService
    AuthModule, // exports AUDIT_LOGGER
    EmbeddingsModule, // exports EmbeddingIndexService
  ],
  controllers: [TaskController],
  providers: [TaskService],
  exports: [TaskService],
})
export class TasksModule {}
