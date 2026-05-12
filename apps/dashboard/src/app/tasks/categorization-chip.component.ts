import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  Output,
  ViewChild,
  signal,
} from '@angular/core';

/**
 * Atomic editable chip — issue 11 — D.
 *
 * Renders the label/value pair as a button by default. Click swaps to
 * an inline input prefilled with the current value; Enter or blur
 * commits the edited value via `(valueChange)`; Escape cancels and the
 * chip collapses back to a button without emitting.
 *
 * Empty / whitespace-only commits are dropped so the user can't
 * accidentally erase a suggestion by pressing Enter on an empty input.
 * The host form keeps the original suggested value in that case.
 */
@Component({
  selector: 'app-categorization-chip',
  standalone: true,
  imports: [],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './categorization-chip.component.html',
})
export class CategorizationChipComponent {
  /** Field label rendered next to the value (e.g., "category", "priority"). */
  @Input({ required: true }) label = '';
  /** Currently displayed value (the suggestion or the user override). */
  @Input({ required: true }) value = '';

  @Output() readonly valueChange = new EventEmitter<string>();

  @ViewChild('editInput', { static: false })
  private editInputRef?: ElementRef<HTMLInputElement>;

  protected readonly editing = signal(false);
  protected readonly draft = signal('');

  startEditing(): void {
    this.draft.set(this.value);
    this.editing.set(true);
    // Focus the input on the next animation frame so the swap renders
    // first. queueMicrotask is a thin wrapper over the microtask queue
    // — sufficient for Angular to flush the *ngIf branch + queryView.
    queueMicrotask(() => {
      const el = this.editInputRef?.nativeElement;
      if (el) {
        el.focus();
        el.select();
      }
    });
  }

  onInput(value: string): void {
    this.draft.set(value);
  }

  onKey(event: KeyboardEvent): void {
    if (event.key === 'Enter') {
      event.preventDefault();
      this.commit();
      return;
    }
    if (event.key === 'Escape') {
      event.preventDefault();
      this.cancel();
    }
  }

  onBlur(): void {
    if (!this.editing()) return;
    this.commit();
  }

  private commit(): void {
    const trimmed = this.draft().trim();
    if (trimmed.length === 0) {
      this.cancel();
      return;
    }
    this.editing.set(false);
    if (trimmed !== this.value) {
      this.valueChange.emit(trimmed);
    }
  }

  private cancel(): void {
    this.editing.set(false);
    this.draft.set('');
  }
}
