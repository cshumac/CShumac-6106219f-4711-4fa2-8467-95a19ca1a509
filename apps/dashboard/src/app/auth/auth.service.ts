import { HttpClient } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import type { AuthenticatedUser, LoginResponse, Role } from '@turbo-vets-init/data';
import { Observable, tap } from 'rxjs';
import { API_BASE_URL } from '../api.tokens';

export const JWT_STORAGE_KEY = 'tv_jwt';

const ROLES: readonly Role[] = ['Owner', 'Admin', 'Viewer'];

@Injectable({ providedIn: 'root' })
export class AuthService {
  private readonly http = inject(HttpClient);
  private readonly base = inject(API_BASE_URL);

  login(email: string, password: string): Observable<LoginResponse> {
    return this.http
      .post<LoginResponse>(`${this.base}/auth/login`, { email, password })
      .pipe(
        tap((res) => {
          localStorage.setItem(JWT_STORAGE_KEY, res.accessToken);
        }),
      );
  }

  logout(): void {
    localStorage.removeItem(JWT_STORAGE_KEY);
  }

  getToken(): string | null {
    return localStorage.getItem(JWT_STORAGE_KEY);
  }

  isAuthenticated(): boolean {
    const token = this.getToken();
    return token !== null && token.length > 0;
  }

  /**
   * Decode the stored JWT's payload segment into an `AuthenticatedUser`.
   * Returns `null` if the token is missing, malformed, or carries a
   * payload whose required claims (sub/email/role/orgId) are absent or
   * invalid. The token is NOT verified — verification happens server-side
   * on every request. Used by the topbar role badge to render without
   * forcing an extra round-trip.
   */
  getClaims(): AuthenticatedUser | null {
    const token = this.getToken();
    if (!token) return null;
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    let json: string;
    try {
      const padded = parts[1].padEnd(parts[1].length + ((4 - (parts[1].length % 4)) % 4), '=');
      const b64 = padded.replace(/-/g, '+').replace(/_/g, '/');
      json = atob(b64);
    } catch {
      return null;
    }
    let payload: unknown;
    try {
      payload = JSON.parse(json);
    } catch {
      return null;
    }
    if (!payload || typeof payload !== 'object') return null;
    const p = payload as Record<string, unknown>;
    const sub = p['sub'];
    const email = p['email'];
    const role = p['role'];
    const orgId = p['orgId'];
    if (
      typeof sub !== 'string' ||
      typeof email !== 'string' ||
      typeof role !== 'string' ||
      typeof orgId !== 'string'
    ) {
      return null;
    }
    if (!(ROLES as readonly string[]).includes(role)) return null;
    return { userId: sub, email, role: role as Role, orgId };
  }
}
