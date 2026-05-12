import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { InjectRepository } from '@nestjs/typeorm';
import {
  AUDIT_LOGGER,
  type AuditLogger,
  verifyPassword,
} from '@turbo-vets-init/auth';
import type {
  JwtPayload,
  LoginDto,
  LoginResponse,
} from '@turbo-vets-init/data';
import { Repository } from 'typeorm';
import { User } from '../users/user.entity';

const EXPIRES_UNITS: Record<string, number> = {
  s: 1,
  m: 60,
  h: 3600,
  d: 86400,
};

const EXPIRES_PATTERN = /^(\d+)([smhd])$/;

@Injectable()
export class AuthService {
  constructor(
    @InjectRepository(User) private readonly users: Repository<User>,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
    @Inject(AUDIT_LOGGER) private readonly audit: AuditLogger,
  ) {}

  async login(dto: LoginDto): Promise<LoginResponse> {
    const user = await this.users.findOne({ where: { email: dto.email } });

    if (!user) {
      await this.audit.log({ action: 'login_failed', email: dto.email });
      throw new UnauthorizedException({ error: 'invalid_credentials' });
    }

    const ok = await verifyPassword(dto.password, user.passwordHash);
    if (!ok) {
      await this.audit.log({
        action: 'login_failed',
        userId: user.id,
        email: user.email,
      });
      throw new UnauthorizedException({ error: 'invalid_credentials' });
    }

    const payload: JwtPayload = {
      sub: user.id,
      email: user.email,
      role: user.role,
      orgId: user.orgId,
    };
    const accessToken = await this.jwt.signAsync(payload);
    const expiresIn = this.expiresInSeconds(
      this.config.get<string>('JWT_EXPIRES_IN', '24h'),
    );

    await this.audit.log({
      action: 'login_succeeded',
      userId: user.id,
      email: user.email,
    });

    return { accessToken, expiresIn };
  }

  private expiresInSeconds(input: string): number {
    const match = EXPIRES_PATTERN.exec(input);
    if (!match) return 0;
    const n = Number(match[1]);
    const unit = match[2];
    return n * (EXPIRES_UNITS[unit] ?? 0);
  }
}
