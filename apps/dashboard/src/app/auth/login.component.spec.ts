import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router } from '@angular/router';
import { LoginComponent } from './login.component';

describe('LoginComponent', () => {
  let fixture: ComponentFixture<LoginComponent>;
  let httpMock: HttpTestingController;
  let router: { navigateByUrl: jest.Mock };

  beforeEach(async () => {
    localStorage.clear();
    router = { navigateByUrl: jest.fn() };
    await TestBed.configureTestingModule({
      imports: [LoginComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: Router, useValue: router },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(LoginComponent);
    httpMock = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    await fixture.whenStable();
  });

  afterEach(() => {
    httpMock.verify();
    localStorage.clear();
    document.documentElement.classList.remove('dark');
    document.documentElement.style.colorScheme = '';
  });

  function el<T extends Element>(sel: string): T {
    const found = fixture.nativeElement.querySelector(sel) as T | null;
    if (!found) {
      throw new Error(`Element not found: ${sel}`);
    }
    return found;
  }

  function setInput(testId: string, value: string): void {
    const input = el<HTMLInputElement>(`[data-testid="${testId}"]`);
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }

  async function submit(): Promise<void> {
    el<HTMLFormElement>('form').dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true }),
    );
    await fixture.whenStable();
    fixture.detectChanges();
  }

  it('renders email + password inputs and a submit button', () => {
    expect(el<HTMLInputElement>('[data-testid="login-email"]').type).toBe(
      'email',
    );
    expect(el<HTMLInputElement>('[data-testid="login-password"]').type).toBe(
      'password',
    );
    expect(
      el<HTMLButtonElement>('[data-testid="login-submit"]').type,
    ).toBe('submit');
  });

  it('renders the app theme toggle before sign-in', () => {
    const toggle = el<HTMLButtonElement>('[data-testid="theme-toggle"]');
    expect(toggle.getAttribute('aria-label')).toMatch(/switch to dark mode/i);
    expect(toggle.getAttribute('aria-pressed')).toBe('false');
  });

  it('on valid submit: POSTs /auth/login, stores tv_jwt, navigates to /tasks', async () => {
    setInput('login-email', 'owner@a.org');
    setInput('login-password', 'pw');
    await fixture.whenStable();
    await submit();

    const req = httpMock.expectOne('/auth/login');
    expect(req.request.method).toBe('POST');
    expect(req.request.body).toEqual({
      email: 'owner@a.org',
      password: 'pw',
    });
    req.flush({ accessToken: 'jwt-1', expiresIn: 86400 });

    await fixture.whenStable();
    fixture.detectChanges();

    expect(localStorage.getItem('tv_jwt')).toBe('jwt-1');
    expect(router.navigateByUrl).toHaveBeenCalledWith('/tasks');
  });

  it('on 401: surfaces an error, does not store token, does not navigate', async () => {
    setInput('login-email', 'owner@a.org');
    setInput('login-password', 'wrong');
    await fixture.whenStable();
    await submit();

    httpMock
      .expectOne('/auth/login')
      .flush(
        { error: 'invalid_credentials' },
        { status: 401, statusText: 'Unauthorized' },
      );

    await fixture.whenStable();
    fixture.detectChanges();

    expect(localStorage.getItem('tv_jwt')).toBeNull();
    expect(router.navigateByUrl).not.toHaveBeenCalled();
    const errEl = fixture.nativeElement.querySelector(
      '[data-testid="login-error"]',
    ) as HTMLElement | null;
    expect(errEl?.textContent ?? '').toMatch(/invalid|incorrect|fail/i);
  });

  it('does not POST when the form is invalid (empty fields)', async () => {
    await submit();
    httpMock.expectNone('/auth/login');
  });

  it('inputs and submit button meet the 44px tap-target minimum (mobile a11y)', () => {
    const email = el<HTMLInputElement>('[data-testid="login-email"]');
    const submitBtn = el<HTMLButtonElement>('[data-testid="login-submit"]');
    const emailClass = email.getAttribute('class') ?? '';
    const submitClass = submitBtn.getAttribute('class') ?? '';
    expect(emailClass).toMatch(/min-h-\[44px\]/);
    expect(submitClass).toMatch(/min-h-\[44px\]/);
  });
});
