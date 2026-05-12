import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthModule } from '../auth.module';
import { User } from '../../users/user.entity';

describe('AuthModule bootstrap', () => {
  const originalSecret = process.env.JWT_SECRET;
  const originalExpires = process.env.JWT_EXPIRES_IN;

  afterEach(() => {
    if (originalSecret !== undefined) {
      process.env.JWT_SECRET = originalSecret;
    } else {
      delete process.env.JWT_SECRET;
    }
    if (originalExpires !== undefined) {
      process.env.JWT_EXPIRES_IN = originalExpires;
    } else {
      delete process.env.JWT_EXPIRES_IN;
    }
  });

  it('refuses to start when JWT_SECRET is unset (no silent default)', async () => {
    delete process.env.JWT_SECRET;
    process.env.JWT_EXPIRES_IN = '24h';

    // Factories registered via `useFactory` are evaluated lazily during
    // dependency resolution, so we have to push the module past compile()
    // into init() before the missing JWT_SECRET surfaces.
    const buildAndInit = async () => {
      const moduleRef = await Test.createTestingModule({
        imports: [
          ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
          TypeOrmModule.forRoot({
            type: 'better-sqlite3',
            database: ':memory:',
            entities: [User],
            synchronize: true,
          }),
          AuthModule,
        ],
      }).compile();
      await moduleRef.init();
    };

    await expect(buildAndInit()).rejects.toThrow(/JWT_SECRET/);
  });
});
