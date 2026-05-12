import { DOCUMENT } from '@angular/common';
import { computed, inject, Injectable, signal } from '@angular/core';

export type ThemeMode = 'light' | 'dark';

export const THEME_STORAGE_KEY = 'tv_theme';

function isThemeMode(value: string | null): value is ThemeMode {
  return value === 'light' || value === 'dark';
}

@Injectable({ providedIn: 'root' })
export class ThemeService {
  private readonly document = inject(DOCUMENT);
  private readonly _mode = signal<ThemeMode>(this.resolveInitialMode());

  readonly mode = this._mode.asReadonly();
  readonly isDark = computed(() => this.mode() === 'dark');

  constructor() {
    this.applyMode(this.mode());
  }

  toggle(): void {
    this.setMode(this.isDark() ? 'light' : 'dark');
  }

  setMode(mode: ThemeMode): void {
    this._mode.set(mode);
    this.persistMode(mode);
    this.applyMode(mode);
  }

  private resolveInitialMode(): ThemeMode {
    const stored = this.readStoredMode();
    if (stored) return stored;
    return this.prefersDark() ? 'dark' : 'light';
  }

  private readStoredMode(): ThemeMode | null {
    try {
      const value = this.windowRef?.localStorage.getItem(THEME_STORAGE_KEY) ?? null;
      return isThemeMode(value) ? value : null;
    } catch {
      return null;
    }
  }

  private persistMode(mode: ThemeMode): void {
    try {
      this.windowRef?.localStorage.setItem(THEME_STORAGE_KEY, mode);
    } catch {
      // Storage can be unavailable in locked-down browsers; the live theme still updates.
    }
  }

  private prefersDark(): boolean {
    const matchMedia = this.windowRef?.matchMedia;
    return (
      typeof matchMedia === 'function' &&
      matchMedia('(prefers-color-scheme: dark)').matches
    );
  }

  private applyMode(mode: ThemeMode): void {
    const root = this.document.documentElement;
    root.classList.toggle('dark', mode === 'dark');
    root.style.colorScheme = mode;
  }

  private get windowRef(): Window | null {
    return this.document.defaultView;
  }
}
