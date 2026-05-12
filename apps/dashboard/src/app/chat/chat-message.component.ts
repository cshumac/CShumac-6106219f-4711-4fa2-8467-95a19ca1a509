import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import type { TaskRef } from '@turbo-vets-init/data';
import { SourceCardComponent } from './source-card.component';

/**
 * One message bubble inside the chat panel. The user/assistant distinction
 * drives the surface style (right-aligned blue vs. left-aligned neutral)
 * and which subordinate regions render (sources only on assistant rows).
 *
 * Token streaming flows in via the `content` signal — issue 08's panel
 * shell mutates the bound signal as new tokens arrive, so the bubble
 * re-renders incrementally without restructuring the DOM.
 */
@Component({
  selector: 'app-chat-message',
  standalone: true,
  imports: [SourceCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './chat-message.component.html',
})
export class ChatMessageComponent {
  readonly role = input.required<'user' | 'assistant'>();
  readonly content = input<string>('');
  readonly sources = input<readonly TaskRef[] | null>(null);
  readonly streaming = input<boolean>(false);

  protected readonly hasSources = computed(() => {
    if (this.role() !== 'assistant') return false;
    const s = this.sources();
    return Array.isArray(s) && s.length > 0;
  });
}
