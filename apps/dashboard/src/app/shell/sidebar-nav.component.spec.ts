import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import { Component } from '@angular/core';
import { LayoutStateService } from './layout-state.service';
import { SidebarNavComponent } from './sidebar-nav.component';

@Component({ standalone: true, template: 'tasks' })
class TasksStub {}

describe('SidebarNavComponent', () => {
  let fixture: ComponentFixture<SidebarNavComponent>;
  let layout: LayoutStateService;

  async function setup(): Promise<void> {
    await TestBed.configureTestingModule({
      imports: [SidebarNavComponent],
      providers: [
        provideRouter([{ path: 'tasks', component: TasksStub }]),
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(SidebarNavComponent);
    layout = TestBed.inject(LayoutStateService);
    fixture.detectChanges();
    await fixture.whenStable();
  }

  it('exposes a sidebar landmark with a single Workspace nav group', async () => {
    await setup();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('[data-testid="shell-sidebar"]')).toBeTruthy();
    const groups = root.querySelectorAll('[data-testid^="sidebar-group-"]');
    const ids = Array.from(groups).map((g) => g.getAttribute('data-testid'));
    expect(ids).toEqual(['sidebar-group-workspace']);
  });

  it('Workspace group includes Tasks / Insights / Audit nav items', async () => {
    await setup();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('[data-testid="shell-nav-tasks"]')).toBeTruthy();
    expect(root.querySelector('[data-testid="shell-nav-insights"]')).toBeTruthy();
    expect(root.querySelector('[data-testid="shell-nav-audit"]')).toBeTruthy();
  });

  it('does not duplicate Tasks with a Search entry that routes to /tasks', async () => {
    await setup();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('[data-testid="shell-nav-search"]')).toBeNull();
  });

  it('Tasks link routes to /tasks (the existing 05 contract)', async () => {
    await setup();
    const link = (fixture.nativeElement as HTMLElement).querySelector<HTMLAnchorElement>(
      '[data-testid="shell-nav-tasks"]',
    );
    expect(link).toBeTruthy();
    expect(link?.getAttribute('href') ?? link?.getAttribute('routerLink')).toMatch(/tasks/);
  });

  it('does not surface an Organization nav item (no org-management UI in scope)', async () => {
    await setup();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('[data-testid="shell-nav-organization"]')).toBeNull();
  });

  it('hides the sidebar by default on mobile (hidden md:flex on the aside)', async () => {
    await setup();
    const aside = (fixture.nativeElement as HTMLElement).querySelector<HTMLElement>(
      '[data-testid="shell-sidebar"]',
    );
    expect(aside).toBeTruthy();
    const cls = aside?.getAttribute('class') ?? '';
    // Mobile: hidden by default; tablet+: visible
    expect(cls).toMatch(/hidden/);
    expect(cls).toMatch(/md:flex/);
  });

  it('exposes the sidebar as a mobile overlay when LayoutStateService.mobileNavOpen=true', async () => {
    await setup();
    layout.toggleMobileNav();
    fixture.detectChanges();
    await fixture.whenStable();
    const overlay = (fixture.nativeElement as HTMLElement).querySelector(
      '[data-testid="shell-sidebar-mobile-overlay"]',
    );
    expect(overlay).toBeTruthy();
  });

  it('clicking a nav link closes the mobile overlay so touch nav works', async () => {
    await setup();
    layout.toggleMobileNav();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(layout.mobileNavOpen()).toBe(true);
    const link = (fixture.nativeElement as HTMLElement).querySelector<HTMLAnchorElement>(
      '[data-testid="shell-nav-tasks"]',
    );
    link?.click();
    await fixture.whenStable();
    expect(layout.mobileNavOpen()).toBe(false);
  });

  it('every nav link meets the 44px tap-target minimum', async () => {
    await setup();
    const links = (fixture.nativeElement as HTMLElement).querySelectorAll(
      'a, button',
    );
    expect(links.length).toBeGreaterThan(0);
    links.forEach((l) => {
      const cls = (l as HTMLElement).getAttribute('class') ?? '';
      expect(cls).toMatch(/(min-h-\[44px\]|tv-tap-target)/);
    });
  });
});
