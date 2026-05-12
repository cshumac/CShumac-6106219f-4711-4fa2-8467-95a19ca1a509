import type { Role } from './role.types';

export interface JwtPayload {
  sub: string;
  email: string;
  role: Role;
  orgId: string;
  iat?: number;
  exp?: number;
}

export interface AuthenticatedUser {
  userId: string;
  email: string;
  role: Role;
  orgId: string;
}
