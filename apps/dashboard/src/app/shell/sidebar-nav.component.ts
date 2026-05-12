import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';
import { LayoutStateService } from './layout-state.service';

interface NavItem {
  testid: string;
  label: string;
  link: string;
  icon: string;
}

const WORKSPACE: readonly NavItem[] = [
  {
    testid: 'shell-nav-tasks',
    label: 'Tasks',
    link: '/tasks',
    icon: 'M9 5H7a2 2 0 00-2 2v12a2 2 0 002 2h10a2 2 0 002-2V7a2 2 0 00-2-2h-2M9 5a2 2 0 002 2h2a2 2 0 002-2M9 5a2 2 0 012-2h2a2 2 0 012 2',
  },
  {
    testid: 'shell-nav-insights',
    label: 'Insights',
    link: '/insights',
    icon: 'M3 3v18h18M7 14l3-3 4 4 5-6',
  },
  {
    testid: 'shell-nav-audit',
    label: 'Audit',
    link: '/audit',
    icon: 'M9 12l2 2 4-4M21 12c0 4.97-4.03 9-9 9s-9-4.03-9-9 4.03-9 9-9 9 4.03 9 9z',
  },
] as const;

@Component({
  selector: 'app-sidebar-nav',
  standalone: true,
  imports: [RouterLink, RouterLinkActive],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './sidebar-nav.component.html',
})
export class SidebarNavComponent {
  private readonly layout = inject(LayoutStateService);

  protected readonly mobileOpen = this.layout.mobileNavOpen;
  protected readonly workspace = WORKSPACE;

  closeMobileNav(): void {
    this.layout.closeMobileNav();
  }
}
