import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter, Router } from '@angular/router';
import { Component } from '@angular/core';
import { LayoutStateService } from './layout-state.service';
import { ChatPanelStateService } from '../chat/chat-panel.state';
import { TopbarComponent } from './topbar.component';

@Component({ standalone: true, template: 'login-stub' })
class LoginStub {}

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

describe('TopbarComponent', () => {
  let fixture: ComponentFixture<TopbarComponent>;

  async function setup(jwt: string | null): Promise<void> {
    if (jwt) localStorage.setItem('tv_jwt', jwt);
    else localStorage.removeItem('tv_jwt');
    await TestBed.configureTestingModule({
      imports: [TopbarComponent],
      providers: [
        provideRouter([{ path: 'login', component: LoginStub }]),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(TopbarComponent);
    fixture.detectChanges();
    await fixture.whenStable();
  }

  afterEach(() => {
    localStorage.clear();
    document.documentElement.classList.remove('dark');
    document.documentElement.style.colorScheme = '';
  });

  it('renders the brand wordmark and a topbar landmark', async () => {
    await setup(makeJwt({ sub: 'u1', email: 'a@b.c', role: 'Owner', orgId: 'org-a' }));
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('[data-testid="shell-topbar"]')).toBeTruthy();
    expect(root.textContent).toContain('TurboVets');
  });

  it('shows the user email + role badge from the JWT claims (Owner palette)', async () => {
    await setup(makeJwt({ sub: 'u1', email: 'owner@a.org', role: 'Owner', orgId: 'org-a' }));
    const root = fixture.nativeElement as HTMLElement;
    const email = root.querySelector('[data-testid="topbar-user-email"]');
    const badge = root.querySelector<HTMLElement>('[data-testid="topbar-role-badge"]');
    expect(email?.textContent).toContain('owner@a.org');
    expect(badge?.textContent ?? '').toMatch(/Owner/);
    const cls = badge?.getAttribute('class') ?? '';
    expect(cls).toMatch(/tv-role-owner/);
    expect(cls).toMatch(/tv-role-badge/);
  });

  it('Admin role uses the admin palette', async () => {
    await setup(makeJwt({ sub: 'u2', email: 'a@b.c', role: 'Admin', orgId: 'org-a' }));
    const badge = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
      '[data-testid="topbar-role-badge"]',
    );
    expect(badge?.getAttribute('class') ?? '').toMatch(/tv-role-admin/);
  });

  it('Viewer role uses the viewer palette', async () => {
    await setup(makeJwt({ sub: 'u3', email: 'v@b.c', role: 'Viewer', orgId: 'org-a' }));
    const badge = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
      '[data-testid="topbar-role-badge"]',
    );
    expect(badge?.getAttribute('class') ?? '').toMatch(/tv-role-viewer/);
  });

  it('omits the email + badge when the JWT is malformed (no claims)', async () => {
    await setup('not-a-jwt');
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('[data-testid="topbar-user-email"]')).toBeFalsy();
    expect(root.querySelector('[data-testid="topbar-role-badge"]')).toBeFalsy();
  });

  it('renders a chat-trigger button (the slot 08 plugs into)', async () => {
    await setup(makeJwt({ sub: 'u', email: 'a@b.c', role: 'Owner', orgId: 'org-a' }));
    const trigger = (fixture.nativeElement as HTMLElement).querySelector(
      'app-chat-trigger',
    );
    expect(trigger).toBeTruthy();
  });

  it('renders the app theme toggle inside authenticated chrome', async () => {
    await setup(makeJwt({ sub: 'u', email: 'a@b.c', role: 'Owner', orgId: 'org-a' }));
    const toggle = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
      '[data-testid="theme-toggle"]',
    );
    expect(toggle).toBeTruthy();
    expect(toggle?.getAttribute('aria-label')).toMatch(/switch to dark mode/i);
    expect(toggle?.getAttribute('aria-pressed')).toBe('false');
  });

  it('renders a hamburger button that toggles LayoutStateService.mobileNavOpen', async () => {
    await setup(makeJwt({ sub: 'u', email: 'a@b.c', role: 'Owner', orgId: 'org-a' }));
    const layout = TestBed.inject(LayoutStateService);
    expect(layout.mobileNavOpen()).toBe(false);

    const hamburger = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
      '[data-testid="topbar-mobile-menu"]',
    );
    expect(hamburger).toBeTruthy();
    hamburger?.click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(layout.mobileNavOpen()).toBe(true);
    hamburger?.click();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(layout.mobileNavOpen()).toBe(false);
  });

  it('logout button (testid kept for compat with shell tests) clears tv_jwt and navigates to /login', async () => {
    await setup(makeJwt({ sub: 'u', email: 'a@b.c', role: 'Owner', orgId: 'org-a' }));
    const router = TestBed.inject(Router);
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

  it('all interactive controls hit the 44px tap-target minimum (a11y baseline)', async () => {
    await setup(makeJwt({ sub: 'u', email: 'a@b.c', role: 'Owner', orgId: 'org-a' }));
    const buttons = (fixture.nativeElement as HTMLElement).querySelectorAll(
      'button',
    );
    expect(buttons.length).toBeGreaterThan(0);
    buttons.forEach((b) => {
      const cls = (b as HTMLElement).getAttribute('class') ?? '';
      expect(cls).toMatch(/(min-h-\[44px\]|tv-tap-target)/);
    });
  });

  it('opens the chat panel when ChatPanelStateService.toggle is invoked via the trigger', async () => {
    await setup(makeJwt({ sub: 'u', email: 'a@b.c', role: 'Owner', orgId: 'org-a' }));
    const chatState = TestBed.inject(ChatPanelStateService);
    expect(chatState.open()).toBe(false);
    const triggerBtn = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
      '[data-testid="chat-trigger"]',
    );
    expect(triggerBtn).toBeTruthy();
    triggerBtn?.click();
    await fixture.whenStable();
    expect(chatState.open()).toBe(true);
  });
});
