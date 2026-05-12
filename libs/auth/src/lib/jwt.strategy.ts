import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { PassportStrategy } from '@nestjs/passport';
import type { AuthenticatedUser, JwtPayload } from '@turbo-vets-init/data';
import { ExtractJwt, Strategy } from 'passport-jwt';

export const JWT_STRATEGY_OPTIONS = Symbol('JWT_STRATEGY_OPTIONS');

export interface JwtStrategyOptions {
  secret: string;
}

@Injectable()
export class JwtStrategy extends PassportStrategy(Strategy) {
  constructor(@Inject(JWT_STRATEGY_OPTIONS) opts: JwtStrategyOptions) {
    super({
      jwtFromRequest: ExtractJwt.fromAuthHeaderAsBearerToken(),
      ignoreExpiration: false,
      secretOrKey: opts.secret,
    });
  }

  async validate(payload: JwtPayload): Promise<AuthenticatedUser> {
    if (!payload?.sub || !payload?.role || !payload?.orgId) {
      throw new UnauthorizedException('invalid_token');
    }
    return {
      userId: payload.sub,
      email: payload.email,
      role: payload.role,
      orgId: payload.orgId,
    };
  }
}
