import { Injectable, signal } from '@angular/core';

/**
 * Shared open/closed state for the chat panel slide-out (issue 05b
 * contract; issue 08 fills the panel with streaming behavior).
 *
 * `app-chat-trigger` writes via `toggle`/`open`/`close`; the panel
 * shell reads `open()` to decide whether to attach the overlay.
 */
@Injectable({ providedIn: 'root' })
export class ChatPanelStateService {
  private readonly _open = signal(false);
  readonly open = this._open.asReadonly();

  toggle(): void {
    this._open.update((v) => !v);
  }

  openPanel(): void {
    this._open.set(true);
  }

  closePanel(): void {
    this._open.set(false);
  }
}
