import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Output,
  computed,
  input,
} from '@angular/core';
import type { ChatTaskDraft } from '@turbo-vets-init/data';

/**
 * Draft preview card rendered inside the chat panel after the server
 * classifies a user message as `intent: 'create_task'`. Displays the
 * model-extracted fields (title, description, category, priority, tags,
 * effort) with two buttons: Confirm (POST /chat/confirm-create) and
 * Cancel (clear the draft, no DB write).
 *
 * The component is stateless on purpose — the parent owns the inflight /
 * error state and toggles `submitting` / `errorMessage` inputs while the
 * confirm round-trip is in flight. This keeps the card a pure
 * presentation surface and lets the parent re-render with the final
 * Task or roll the draft back to a clean state on Cancel.
 */
@Component({
  selector: 'app-draft-card',
  standalone: true,
  imports: [],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './draft-card.component.html',
})
export class DraftCardComponent {
  readonly draft = input.required<ChatTaskDraft>();
  readonly submitting = input<boolean>(false);
  readonly errorMessage = input<string | null>(null);

  @Output() readonly confirm = new EventEmitter<ChatTaskDraft>();
  @Output() readonly cancelled = new EventEmitter<void>();

  protected readonly hasDescription = computed(
    () => typeof this.draft().description === 'string' &&
      (this.draft().description as string).length > 0,
  );

  protected readonly hasTags = computed(
    () => Array.isArray(this.draft().tags) && (this.draft().tags as string[]).length > 0,
  );

  protected onConfirm(): void {
    if (this.submitting()) return;
    this.confirm.emit(this.draft());
  }

  protected onCancel(): void {
    this.cancelled.emit();
  }
}
