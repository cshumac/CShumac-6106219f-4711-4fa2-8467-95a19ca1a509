import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { Router } from '@angular/router';
import { AuthService } from '../auth/auth.service';
import { ChatTriggerComponent } from '../chat/chat-trigger.component';
import { ThemeToggleComponent } from '../theme/theme-toggle.component';
import { LayoutStateService } from './layout-state.service';

const ROLE_PALETTE: Record<string, string> = {
  Owner: 'tv-role-owner',
  Admin: 'tv-role-admin',
  Viewer: 'tv-role-viewer',
};

@Component({
  selector: 'app-topbar',
  standalone: true,
  imports: [ChatTriggerComponent, ThemeToggleComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './topbar.component.html',
})
export class TopbarComponent {
  private readonly auth = inject(AuthService);
  private readonly router = inject(Router);
  private readonly layout = inject(LayoutStateService);

  protected readonly claims = computed(() => this.auth.getClaims());
  protected readonly rolePalette = computed(() => {
    const c = this.claims();
    return c ? (ROLE_PALETTE[c.role] ?? 'tv-role-viewer') : '';
  });

  toggleMobileNav(): void {
    this.layout.toggleMobileNav();
  }

  logout(): void {
    this.auth.logout();
    this.router.navigateByUrl('/login');
  }
}
