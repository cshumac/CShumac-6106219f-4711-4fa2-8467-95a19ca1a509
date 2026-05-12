import { ExecutionContext } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { IS_PUBLIC_KEY, JwtAuthGuard } from './jwt-auth.guard';

describe('JwtAuthGuard.canActivate', () => {
  const ctx = {
    getHandler: () => ({}),
    getClass: () => ({}),
  } as unknown as ExecutionContext;

  it('returns true when @Public() metadata is set on handler or class, without delegating', () => {
    const reflector = new Reflector();
    const spy = jest
      .spyOn(reflector, 'getAllAndOverride')
      .mockReturnValueOnce(true);
    const guard = new JwtAuthGuard(reflector);

    expect(guard.canActivate(ctx)).toBe(true);
    expect(spy).toHaveBeenCalledWith(IS_PUBLIC_KEY, [
      ctx.getHandler(),
      ctx.getClass(),
    ]);
  });

  it('delegates to the parent passport guard when @Public() metadata is absent', () => {
    const reflector = new Reflector();
    jest.spyOn(reflector, 'getAllAndOverride').mockReturnValueOnce(undefined);
    const guard = new JwtAuthGuard(reflector);

    const parentProto = Object.getPrototypeOf(JwtAuthGuard.prototype);
    const superSpy = jest
      .spyOn(parentProto, 'canActivate')
      .mockReturnValue('SUPER_DELEGATED' as unknown as boolean);

    expect(guard.canActivate(ctx)).toBe(
      'SUPER_DELEGATED' as unknown as boolean,
    );
    expect(superSpy).toHaveBeenCalledWith(ctx);
    superSpy.mockRestore();
  });
});
