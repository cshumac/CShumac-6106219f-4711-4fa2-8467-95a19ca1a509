import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { APP_GUARD } from '@nestjs/core';
import { TypeOrmModule } from '@nestjs/typeorm';
import { JwtAuthGuard, RolesGuard } from '@turbo-vets-init/auth';
import { AuditLog } from '../audit/audit-log.entity';
import { AuditModule } from '../audit/audit.module';
import { AuthModule } from '../auth/auth.module';
import { CategorizeModule } from '../categorize/categorize.module';
import { ChatMessageEntity } from '../chat/chat-message.entity';
import { ChatModule } from '../chat/chat.module';
import { EmbeddingsModule } from '../embeddings/embeddings.module';
import { TaskEmbedding } from '../embeddings/task-embedding.entity';
import { LlmInteraction } from '../llm/llm-interaction.entity';
import { LlmModule } from '../llm/llm.module';
import { Organization } from '../orgs/organization.entity';
import { OrgsModule } from '../orgs/orgs.module';
import { ReportsModule } from '../reports/reports.module';
import { Task } from '../tasks/task.entity';
import { TasksModule } from '../tasks/tasks.module';
import { User } from '../users/user.entity';
import { AppController } from './app.controller';
import { AppService } from './app.service';

export const APP_ENV_FILE_PATHS = ['.env.local', '.env'];

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, envFilePath: APP_ENV_FILE_PATHS }),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      useFactory: (config: ConfigService) => ({
        type: 'better-sqlite3' as const,
        database: config.get<string>('DB_PATH', './data/turbovets.sqlite'),
        entities: [
          User,
          Organization,
          Task,
          AuditLog,
          TaskEmbedding,
          ChatMessageEntity,
          LlmInteraction,
        ],
        synchronize: true,
      }),
      inject: [ConfigService],
    }),
    AuditModule,
    AuthModule,
    OrgsModule,
    EmbeddingsModule,
    LlmModule,
    TasksModule,
    ChatModule,
    CategorizeModule,
    ReportsModule,
  ],
  controllers: [AppController],
  providers: [
    AppService,
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: RolesGuard },
  ],
})
export class AppModule {}
