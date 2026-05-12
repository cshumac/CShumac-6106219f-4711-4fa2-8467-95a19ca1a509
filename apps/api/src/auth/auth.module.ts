import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { JwtModule, type JwtModuleOptions } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { TypeOrmModule } from '@nestjs/typeorm';
import {
  JWT_STRATEGY_OPTIONS,
  JwtStrategy,
} from '@turbo-vets-init/auth';
import { AuditModule } from '../audit/audit.module';
import { User } from '../users/user.entity';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';

@Module({
  imports: [
    ConfigModule,
    PassportModule,
    TypeOrmModule.forFeature([User]),
    AuditModule,
    JwtModule.registerAsync({
      imports: [ConfigModule],
      useFactory: (config: ConfigService): JwtModuleOptions => {
        const secret = config.get<string>('JWT_SECRET');
        if (!secret) {
          throw new Error('AuthModule: JWT_SECRET must be set');
        }
        const expiresIn = config.get<string>('JWT_EXPIRES_IN', '24h');
        return {
          secret,
          // jsonwebtoken accepts '24h'-style strings at runtime; its TS types
          // now require a stricter StringValue template literal.
          signOptions: { expiresIn: expiresIn as unknown as number },
        };
      },
      inject: [ConfigService],
    }),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    {
      provide: JWT_STRATEGY_OPTIONS,
      useFactory: (config: ConfigService) => {
        const secret = config.get<string>('JWT_SECRET');
        if (!secret) {
          throw new Error('AuthModule: JWT_SECRET must be set');
        }
        return { secret };
      },
      inject: [ConfigService],
    },
    JwtStrategy,
  ],
  // AUDIT_LOGGER is bound by AuditModule (DbAuditLogger). Re-exported via
  // `exports: [AuditModule]` so existing consumers (TasksModule) keep
  // their `AuthModule, // exports AUDIT_LOGGER` import unchanged.
  exports: [AuthService, AuditModule],
})
export class AuthModule {}
