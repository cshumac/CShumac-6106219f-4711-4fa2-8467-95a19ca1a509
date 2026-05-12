import { Injectable, signal } from '@angular/core';

/**
 * Cross-component layout state shared between the topbar (writer) and
 * the sidebar-nav (reader).
 *
 * `mobileNavOpen` drives the mobile sidebar overlay: the topbar's
 * hamburger toggles it, the sidebar shows itself as a full-screen
 * overlay when true, and a route navigation closes it again so links
 * still work on touch.
 */
@Injectable({ providedIn: 'root' })
export class LayoutStateService {
  private readonly _mobileNavOpen = signal(false);
  readonly mobileNavOpen = this._mobileNavOpen.asReadonly();

  toggleMobileNav(): void {
    this._mobileNavOpen.update((v) => !v);
  }

  closeMobileNav(): void {
    this._mobileNavOpen.set(false);
  }
}
