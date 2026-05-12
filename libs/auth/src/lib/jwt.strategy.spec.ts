import { UnauthorizedException } from '@nestjs/common';
import type { JwtPayload } from '@turbo-vets-init/data';
import { JwtStrategy } from './jwt.strategy';

describe('JwtStrategy.validate', () => {
  const strategy = new JwtStrategy({ secret: 'test-secret' });

  it('returns the AuthenticatedUser when the payload is well-formed', async () => {
    const payload: JwtPayload = {
      sub: 'u-1',
      email: 'a@b.c',
      role: 'Owner',
      orgId: 'o-1',
    };
    await expect(strategy.validate(payload)).resolves.toEqual({
      userId: 'u-1',
      email: 'a@b.c',
      role: 'Owner',
      orgId: 'o-1',
    });
  });

  it('throws UnauthorizedException when sub is missing', async () => {
    await expect(
      strategy.validate({
        email: 'a@b.c',
        role: 'Owner',
        orgId: 'o-1',
      } as unknown as JwtPayload),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('throws UnauthorizedException when role is missing', async () => {
    await expect(
      strategy.validate({
        sub: 'u-1',
        email: 'a@b.c',
        orgId: 'o-1',
      } as unknown as JwtPayload),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('throws UnauthorizedException when orgId is missing', async () => {
    await expect(
      strategy.validate({
        sub: 'u-1',
        email: 'a@b.c',
        role: 'Owner',
      } as unknown as JwtPayload),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });
});
