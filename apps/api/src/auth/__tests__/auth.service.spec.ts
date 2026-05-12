import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import {
  AUDIT_LOGGER,
  type AuditLogger,
  hashPassword,
} from '@turbo-vets-init/auth';
import type { JwtPayload } from '@turbo-vets-init/data';
import { AuthService } from '../auth.service';
import { User } from '../../users/user.entity';

describe('AuthService.login', () => {
  let service: AuthService;
  let userRepo: { findOne: jest.Mock };
  let jwt: { signAsync: jest.Mock };
  let audit: { log: jest.Mock };
  let owner: User;

  beforeEach(async () => {
    owner = {
      id: 'u-1',
      email: 'owner@a.org',
      passwordHash: await hashPassword('pw'),
      role: 'Owner',
      orgId: 'o-1',
      createdAt: new Date(),
      updatedAt: new Date(),
    } as User;

    userRepo = { findOne: jest.fn() };
    jwt = { signAsync: jest.fn().mockResolvedValue('signed.jwt.token') };
    audit = { log: jest.fn().mockResolvedValue(undefined) };

    const config: Partial<ConfigService> = {
      get: jest.fn((key: string, fallback?: unknown) => {
        if (key === 'JWT_EXPIRES_IN') return '24h';
        return fallback;
      }) as unknown as ConfigService['get'],
      getOrThrow: jest.fn((key: string) => {
        if (key === 'JWT_SECRET') return 'test-secret';
        if (key === 'JWT_EXPIRES_IN') return '24h';
        throw new Error(`missing ${key}`);
      }) as unknown as ConfigService['getOrThrow'],
    };

    const moduleRef = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: getRepositoryToken(User), useValue: userRepo },
        { provide: JwtService, useValue: jwt },
        { provide: ConfigService, useValue: config },
        { provide: AUDIT_LOGGER, useValue: audit as AuditLogger },
      ],
    }).compile();

    service = moduleRef.get(AuthService);
  });

  it('returns { accessToken, expiresIn } and signs a JwtPayload for valid credentials', async () => {
    userRepo.findOne.mockResolvedValue(owner);

    const result = await service.login({
      email: 'owner@a.org',
      password: 'pw',
    });

    expect(result.accessToken).toBe('signed.jwt.token');
    expect(typeof result.expiresIn).toBe('number');

    const payload = jwt.signAsync.mock.calls[0][0] as JwtPayload;
    expect(payload).toEqual({
      sub: 'u-1',
      email: 'owner@a.org',
      role: 'Owner',
      orgId: 'o-1',
    });
  });

  it('throws UnauthorizedException with code "invalid_credentials" for a wrong password', async () => {
    userRepo.findOne.mockResolvedValue(owner);

    await expect(
      service.login({ email: 'owner@a.org', password: 'wrong' }),
    ).rejects.toMatchObject({
      response: { error: 'invalid_credentials' },
      status: 401,
    });
    expect(jwt.signAsync).not.toHaveBeenCalled();
  });

  it('throws UnauthorizedException with code "invalid_credentials" for an unknown email (uniform error, no field-leak)', async () => {
    userRepo.findOne.mockResolvedValue(null);

    await expect(
      service.login({ email: 'ghost@a.org', password: 'pw' }),
    ).rejects.toMatchObject({
      response: { error: 'invalid_credentials' },
      status: 401,
    });
    expect(jwt.signAsync).not.toHaveBeenCalled();
  });

  it('returns expiresIn matching JWT_EXPIRES_IN env in seconds (24h => 86400)', async () => {
    userRepo.findOne.mockResolvedValue(owner);

    const result = await service.login({
      email: 'owner@a.org',
      password: 'pw',
    });

    expect(result.expiresIn).toBe(86400);
  });

  it('emits AuditLogger.log({action:"login_succeeded", userId, email}) on a successful login', async () => {
    userRepo.findOne.mockResolvedValue(owner);

    await service.login({ email: 'owner@a.org', password: 'pw' });

    expect(audit.log).toHaveBeenCalledWith(
      expect.objectContaining({
        action: 'login_succeeded',
        userId: 'u-1',
        email: 'owner@a.org',
      }),
    );
  });

  it('emits AuditLogger.log({action:"login_failed", email}) on a failed login, never including the password', async () => {
    userRepo.findOne.mockResolvedValue(owner);

    await service
      .login({ email: 'owner@a.org', password: 'super-secret-attempt' })
      .catch(() => {
        /* expected */
      });

    const failCall = audit.log.mock.calls.find(
      ([entry]: [{ action: string }]) => entry.action === 'login_failed',
    );
    if (!failCall) {
      throw new Error('expected a login_failed audit entry');
    }
    expect(failCall[0]).toEqual(
      expect.objectContaining({
        action: 'login_failed',
        email: 'owner@a.org',
      }),
    );
    const serialized = JSON.stringify(failCall[0]);
    expect(serialized).not.toContain('super-secret-attempt');
    expect(serialized).not.toMatch(/passwordHash/i);
  });
});
