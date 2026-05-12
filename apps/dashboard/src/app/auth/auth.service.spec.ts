import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { TestBed } from '@angular/core/testing';
import { API_BASE_URL } from '../api.tokens';
import { AuthService, JWT_STORAGE_KEY } from './auth.service';

describe('AuthService', () => {
  let service: AuthService;
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: '' },
      ],
    });
    service = TestBed.inject(AuthService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    localStorage.clear();
  });

  it('exports the JWT storage key as tv_jwt', () => {
    expect(JWT_STORAGE_KEY).toBe('tv_jwt');
  });

  describe('login', () => {
    it('POSTs /auth/login with email + password', (done) => {
      service.login('owner@a.org', 'pw').subscribe(() => done());
      const req = http.expectOne('/auth/login');
      expect(req.request.method).toBe('POST');
      expect(req.request.body).toEqual({
        email: 'owner@a.org',
        password: 'pw',
      });
      req.flush({ accessToken: 'jwt-1', expiresIn: 86400 });
    });

    it('stores accessToken in localStorage under tv_jwt on success', (done) => {
      service.login('owner@a.org', 'pw').subscribe(() => {
        expect(localStorage.getItem('tv_jwt')).toBe('jwt-abc');
        done();
      });
      http
        .expectOne('/auth/login')
        .flush({ accessToken: 'jwt-abc', expiresIn: 86400 });
    });

    it('does NOT store the token on 401', (done) => {
      service.login('owner@a.org', 'wrong').subscribe({
        next: () => done.fail('expected failure'),
        error: () => {
          expect(localStorage.getItem('tv_jwt')).toBeNull();
          done();
        },
      });
      http
        .expectOne('/auth/login')
        .flush(
          { error: 'invalid_credentials' },
          { status: 401, statusText: 'Unauthorized' },
        );
    });

    it('uses the API_BASE_URL prefix when configured', (done) => {
      TestBed.resetTestingModule();
      localStorage.clear();
      TestBed.configureTestingModule({
        providers: [
          provideHttpClient(),
          provideHttpClientTesting(),
          { provide: API_BASE_URL, useValue: 'http://api.test' },
        ],
      });
      const svc = TestBed.inject(AuthService);
      const httpLocal = TestBed.inject(HttpTestingController);
      svc.login('a@b.c', 'x').subscribe(() => done());
      const req = httpLocal.expectOne('http://api.test/auth/login');
      req.flush({ accessToken: 't', expiresIn: 1 });
      httpLocal.verify();
    });
  });

  describe('getToken', () => {
    it('returns the stored JWT', () => {
      localStorage.setItem('tv_jwt', 'token-xyz');
      expect(service.getToken()).toBe('token-xyz');
    });
    it('returns null when no token is stored', () => {
      expect(service.getToken()).toBeNull();
    });
  });

  describe('isAuthenticated', () => {
    it('is true when a non-empty token is in localStorage', () => {
      localStorage.setItem('tv_jwt', 'a.b.c');
      expect(service.isAuthenticated()).toBe(true);
    });
    it('is false when no token exists', () => {
      expect(service.isAuthenticated()).toBe(false);
    });
    it('is false when the stored token is empty string', () => {
      localStorage.setItem('tv_jwt', '');
      expect(service.isAuthenticated()).toBe(false);
    });
  });

  describe('logout', () => {
    it('removes the JWT from localStorage', () => {
      localStorage.setItem('tv_jwt', 'x');
      service.logout();
      expect(localStorage.getItem('tv_jwt')).toBeNull();
    });
  });

  describe('getClaims (issue 05b)', () => {
    function makeJwt(payload: object): string {
      const header = base64Url(JSON.stringify({ alg: 'HS256', typ: 'JWT' }));
      const body = base64Url(JSON.stringify(payload));
      return `${header}.${body}.sig`;
    }

    function base64Url(s: string): string {
      return Buffer.from(s, 'utf8')
        .toString('base64')
        .replace(/\+/g, '-')
        .replace(/\//g, '_')
        .replace(/=+$/, '');
    }

    it('returns null when no token is stored', () => {
      expect(service.getClaims()).toBeNull();
    });

    it('decodes the JWT payload into {userId,email,role,orgId}', () => {
      const token = makeJwt({
        sub: 'u-1',
        email: 'owner@a.org',
        role: 'Owner',
        orgId: 'org-a',
        iat: 1,
        exp: 2,
      });
      localStorage.setItem('tv_jwt', token);
      expect(service.getClaims()).toEqual({
        userId: 'u-1',
        email: 'owner@a.org',
        role: 'Owner',
        orgId: 'org-a',
      });
    });

    it('returns null when the token is malformed (not three segments)', () => {
      localStorage.setItem('tv_jwt', 'not-a-jwt');
      expect(service.getClaims()).toBeNull();
    });

    it('returns null when the payload is not valid base64url JSON', () => {
      localStorage.setItem('tv_jwt', 'aaa.@@not-json@@.sig');
      expect(service.getClaims()).toBeNull();
    });

    it('returns null when role/email/orgId/sub are missing', () => {
      const token = makeJwt({ sub: 'u-1', email: 'a@b.c' }); // missing role + orgId
      localStorage.setItem('tv_jwt', token);
      expect(service.getClaims()).toBeNull();
    });

    it('returns null when role is not Owner/Admin/Viewer', () => {
      const token = makeJwt({
        sub: 'u-1',
        email: 'a@b.c',
        role: 'Hacker',
        orgId: 'org-a',
      });
      localStorage.setItem('tv_jwt', token);
      expect(service.getClaims()).toBeNull();
    });
  });
});
