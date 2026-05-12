import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Output,
  computed,
  input,
} from '@angular/core';
import { RouterLink } from '@angular/router';
import type { Task } from '@turbo-vets-init/data';

@Component({
  selector: 'app-task-card',
  standalone: true,
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './task-card.component.html',
})
export class TaskCardComponent {
  readonly task = input.required<Task>();
  /**
   * Issue 09 — optional similarity score for cards rendered by a
   * semantic-mode `/tasks/search` response. `null` / `undefined` means
   * "this card is not part of a semantic result set", so the score
   * badge slot stays empty (keyword and unsearched lists never fill it).
   */
  readonly score = input<number | null | undefined>(null);
  readonly canMutate = input(true);
  readonly dragDisabled = input(false);

  protected readonly isDragDisabled = computed(
    () => !this.canMutate() || this.dragDisabled(),
  );

  protected readonly scoreText = computed<string | null>(() => {
    const v = this.score();
    if (v === null || v === undefined) return null;
    return v.toFixed(2);
  });

  @Output() readonly cycleStatus = new EventEmitter<Task>();
  @Output() readonly edit = new EventEmitter<Task>();
  @Output() readonly delete = new EventEmitter<Task>();

  onCycle(): void {
    this.cycleStatus.emit(this.task());
  }

  onEdit(): void {
    this.edit.emit(this.task());
  }

  onDelete(): void {
    this.delete.emit(this.task());
  }
}
