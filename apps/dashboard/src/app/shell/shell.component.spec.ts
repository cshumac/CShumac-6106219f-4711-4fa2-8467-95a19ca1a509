import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { Component } from '@angular/core';
import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ShellComponent } from './shell.component';

@Component({ standalone: true, template: 'tasks-stub' })
class TasksStub {}

@Component({ standalone: true, template: 'login-stub' })
class LoginStub {}

describe('ShellComponent', () => {
  let fixture: ComponentFixture<ShellComponent>;
  let router: Router;

  beforeEach(async () => {
    localStorage.setItem('tv_jwt', 'present');
    await TestBed.configureTestingModule({
      imports: [ShellComponent],
      providers: [
        provideRouter([
          { path: 'tasks', component: TasksStub },
          { path: 'login', component: LoginStub },
        ]),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(ShellComponent);
    router = TestBed.inject(Router);
    fixture.detectChanges();
    await fixture.whenStable();
  });

  afterEach(() => localStorage.clear());

  it('renders a sidebar nav and a router-outlet for child routes', () => {
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('[data-testid="shell-sidebar"]')).toBeTruthy();
    expect(root.querySelector('router-outlet')).toBeTruthy();
  });

  it('sidebar contains a Tasks navigation link pointing to /tasks', () => {
    const link = (fixture.nativeElement as HTMLElement).querySelector<HTMLAnchorElement>(
      '[data-testid="shell-nav-tasks"]',
    );
    expect(link).toBeTruthy();
    expect(link?.getAttribute('href') ?? link?.getAttribute('routerLink')).toMatch(/tasks/);
  });

  it('logout button clears tv_jwt and navigates to /login', async () => {
    const navSpy = jest.spyOn(router, 'navigateByUrl');
    const btn = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
      '[data-testid="shell-logout"]',
    );
    expect(btn).toBeTruthy();
    btn?.click();
    await fixture.whenStable();
    expect(localStorage.getItem('tv_jwt')).toBeNull();
    expect(navSpy).toHaveBeenCalledWith('/login');
  });

  it('layout uses Tailwind responsive classes (mobile-first stacking)', () => {
    const root = fixture.nativeElement as HTMLElement;
    const container = root.querySelector('[data-testid="shell-container"]');
    expect(container).toBeTruthy();
    const cls = container?.getAttribute('class') ?? '';
    // Single column on mobile, 2-column with sidebar on tablet+
    expect(cls).toMatch(/flex/);
    expect(cls).toMatch(/(md:flex-row|sm:flex-row|lg:flex-row)/);
    expect(cls).toMatch(/flex-col/);
  });
});
