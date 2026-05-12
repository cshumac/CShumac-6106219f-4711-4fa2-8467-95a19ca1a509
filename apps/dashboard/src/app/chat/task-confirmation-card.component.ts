import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  Output,
  computed,
  input,
} from '@angular/core';
import type { UpdateTaskDto } from '@turbo-vets-init/data';

export interface ChatUpdateTaskDraft {
  taskId: string;
  title?: string | null;
  changes: UpdateTaskDto;
}

export interface ChatDeleteTaskDraft {
  taskId: string;
  title?: string | null;
  reason?: string | null;
}

export type ChatTaskMutationConfirmation =
  | { kind: 'update'; draft: ChatUpdateTaskDraft }
  | { kind: 'delete'; draft: ChatDeleteTaskDraft };

@Component({
  selector: 'app-task-confirmation-card',
  standalone: true,
  imports: [],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './task-confirmation-card.component.html',
})
export class TaskConfirmationCardComponent {
  readonly confirmation = input.required<ChatTaskMutationConfirmation>();
  readonly submitting = input<boolean>(false);
  readonly errorMessage = input<string | null>(null);

  @Output() readonly confirm = new EventEmitter<ChatTaskMutationConfirmation>();
  @Output() readonly cancelled = new EventEmitter<void>();

  protected readonly actionLabel = computed(() =>
    this.confirmation().kind === 'update' ? 'Update task' : 'Delete task',
  );

  protected readonly title = computed(() => {
    const draft = this.confirmation().draft;
    return draft.title || draft.taskId;
  });

  protected readonly changeEntries = computed(() => {
    const current = this.confirmation();
    if (current.kind !== 'update') return [];
    return Object.entries(current.draft.changes)
      .filter(([, value]) => value !== undefined)
      .map(([key, value]) => ({ key, value: formatValue(value) }));
  });

  protected readonly deleteReason = computed(() => {
    const current = this.confirmation();
    return current.kind === 'delete' ? current.draft.reason || null : null;
  });

  protected onConfirm(): void {
    if (this.submitting()) return;
    this.confirm.emit(this.confirmation());
  }

  protected onCancel(): void {
    if (!this.submitting()) this.cancelled.emit();
  }
}

function formatValue(value: unknown): string {
  if (value === null) return 'Cleared';
  if (Array.isArray(value)) return value.length > 0 ? value.join(', ') : 'None';
  return String(value);
}
