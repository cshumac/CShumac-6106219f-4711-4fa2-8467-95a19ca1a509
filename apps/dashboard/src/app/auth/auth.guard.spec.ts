import { TestBed } from '@angular/core/testing';
import {
  ActivatedRouteSnapshot,
  Router,
  RouterStateSnapshot,
  UrlTree,
} from '@angular/router';
import { authGuard } from './auth.guard';

describe('authGuard', () => {
  let router: { parseUrl: jest.Mock };

  beforeEach(() => {
    localStorage.clear();
    router = { parseUrl: jest.fn((url: string) => ({ __url: url } as unknown as UrlTree)) };
    TestBed.configureTestingModule({
      providers: [{ provide: Router, useValue: router }],
    });
  });

  function run(): boolean | UrlTree {
    return TestBed.runInInjectionContext(() =>
      authGuard(
        {} as ActivatedRouteSnapshot,
        {} as RouterStateSnapshot,
      ) as boolean | UrlTree,
    );
  }

  it('returns true when a JWT exists in localStorage', () => {
    localStorage.setItem('tv_jwt', 'present');
    expect(run()).toBe(true);
    expect(router.parseUrl).not.toHaveBeenCalled();
  });

  it('redirects to /login when no JWT', () => {
    const result = run();
    expect(router.parseUrl).toHaveBeenCalledWith('/login');
    expect(result).toEqual({ __url: '/login' });
  });

  it('redirects to /login when token is empty string', () => {
    localStorage.setItem('tv_jwt', '');
    run();
    expect(router.parseUrl).toHaveBeenCalledWith('/login');
  });
});
