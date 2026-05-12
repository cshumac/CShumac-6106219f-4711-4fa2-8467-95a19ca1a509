import {
  ChangeDetectionStrategy,
  Component,
  OnDestroy,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import type { Task } from '@turbo-vets-init/data';
import { Subscription } from 'rxjs';
import { AuthService } from '../auth/auth.service';
import { TaskDeleteConfirmModalComponent } from './task-delete-confirm-modal.component';
import { buildUpdateDto } from './task-edit.helpers';
import {
  TaskEditModalComponent,
  type TaskEditPayload,
} from './task-edit-modal.component';
import { TaskService } from './task.service';

@Component({
  selector: 'app-task-detail-page',
  standalone: true,
  imports: [
    RouterLink,
    TaskEditModalComponent,
    TaskDeleteConfirmModalComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './task-detail-page.component.html',
})
export class TaskDetailPageComponent implements OnInit, OnDestroy {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly tasksApi = inject(TaskService);
  private readonly auth = inject(AuthService);

  private routeSub: Subscription | null = null;
  private loadSub: Subscription | null = null;
  private editSub: Subscription | null = null;
  private deleteSub: Subscription | null = null;

  protected readonly task = signal<Task | null>(null);
  protected readonly loading = signal(false);
  protected readonly loadError = signal<string | null>(null);
  protected readonly editing = signal(false);
  protected readonly editSaving = signal(false);
  protected readonly editError = signal<string | null>(null);
  protected readonly deleting = signal(false);
  protected readonly deleteSaving = signal(false);
  protected readonly deleteError = signal<string | null>(null);

  protected readonly role = this.auth.getClaims()?.role ?? null;
  protected readonly canMutate = computed(
    () => this.role === 'Owner' || this.role === 'Admin',
  );

  ngOnInit(): void {
    this.routeSub = this.route.paramMap.subscribe((params) => {
      const id = params.get('id');
      if (!id) {
        this.task.set(null);
        this.loadError.set('Task not found.');
        return;
      }
      this.loadTask(id);
    });
  }

  ngOnDestroy(): void {
    this.routeSub?.unsubscribe();
    this.loadSub?.unsubscribe();
    this.editSub?.unsubscribe();
    this.deleteSub?.unsubscribe();
  }

  protected openEdit(): void {
    if (!this.canMutate() || !this.task()) return;
    this.editError.set(null);
    this.editSaving.set(false);
    this.editing.set(true);
  }

  protected closeEdit(): void {
    if (this.editSaving()) return;
    this.editing.set(false);
    this.editError.set(null);
  }

  protected saveEdit(payload: TaskEditPayload): void {
    const current = this.task();
    if (!current || !this.canMutate()) return;
    this.editSaving.set(true);
    this.editError.set(null);
    this.editSub?.unsubscribe();
    this.editSub = this.tasksApi.update(current.id, buildUpdateDto(payload)).subscribe({
      next: (updated) => {
        this.task.set(updated);
        this.editing.set(false);
        this.editSaving.set(false);
      },
      error: () => {
        this.editSaving.set(false);
        this.editError.set('Could not save changes. Try again.');
      },
    });
  }

  protected openDelete(): void {
    if (!this.canMutate() || !this.task()) return;
    this.deleteError.set(null);
    this.deleteSaving.set(false);
    this.deleting.set(true);
  }

  protected closeDelete(): void {
    if (this.deleteSaving()) return;
    this.deleting.set(false);
    this.deleteError.set(null);
  }

  protected confirmDelete(task: Task): void {
    if (!this.canMutate()) return;
    this.deleteSaving.set(true);
    this.deleteError.set(null);
    this.deleteSub?.unsubscribe();
    this.deleteSub = this.tasksApi.remove(task.id).subscribe({
      next: () => {
        this.deleteSaving.set(false);
        void this.router.navigate(['/tasks']);
      },
      error: () => {
        this.deleteSaving.set(false);
        this.deleteError.set('Could not delete task. Try again.');
      },
    });
  }

  protected formatDate(value: Date | string): string {
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) return 'Unknown';
    return date.toLocaleString(undefined, {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    });
  }

  private loadTask(id: string): void {
    this.loadSub?.unsubscribe();
    this.loading.set(true);
    this.loadError.set(null);
    this.task.set(null);
    this.loadSub = this.tasksApi.get(id).subscribe({
      next: (task) => {
        this.task.set(task);
        this.loading.set(false);
      },
      error: () => {
        this.loading.set(false);
        this.loadError.set('Task not found.');
      },
    });
  }
}
