import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  HostListener,
  Output,
  input,
} from '@angular/core';
import type { Task } from '@turbo-vets-init/data';

@Component({
  selector: 'app-task-delete-confirm-modal',
  standalone: true,
  imports: [],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './task-delete-confirm-modal.component.html',
})
export class TaskDeleteConfirmModalComponent {
  readonly task = input.required<Task>();
  readonly submitting = input<boolean>(false);
  readonly errorMessage = input<string | null>(null);

  @Output() readonly confirm = new EventEmitter<Task>();
  @Output() readonly dismiss = new EventEmitter<void>();

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (!this.submitting()) this.dismiss.emit();
  }

  onBackdropClick(event: MouseEvent): void {
    if (!this.submitting() && event.target === event.currentTarget) {
      this.dismiss.emit();
    }
  }

  onConfirm(): void {
    if (this.submitting()) return;
    this.confirm.emit(this.task());
  }

  onCancel(): void {
    if (!this.submitting()) this.dismiss.emit();
  }
}
