import {
  ChangeDetectionStrategy,
  Component,
  EventEmitter,
  HostListener,
  OnInit,
  Output,
  computed,
  input,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import type {
  Task,
  TaskPriority,
  TaskStatus,
} from '@turbo-vets-init/data';

/**
 * Mirror of `TASK_PRIORITIES` / `TASK_STATUSES` from `@turbo-vets-init/data`.
 * Inlined here because the dashboard's jest config uses
 * `jest-preset-angular` rather than the nx preset, so it does not
 * resolve nx workspace path-mappings for *runtime* imports — only
 * `import type` works. The `satisfies` clauses pin these to the
 * canonical types, so a server-side rename would surface as a build
 * error here, not silent drift.
 */
const PRIORITIES = ['low', 'medium', 'high'] as const satisfies readonly TaskPriority[];
const STATUSES = ['todo', 'in_progress', 'done'] as const satisfies readonly TaskStatus[];

/**
 * Payload emitted by the edit modal's `(save)` output. Fields use
 * `undefined` to mean "user did not change this" and `null` to mean
 * "user cleared this field". The host page translates that into an
 * `UpdateTaskDto` where untouched fields are simply omitted from the
 * PUT body — minimal surface area, easier to reason about server-side.
 */
export interface TaskEditPayload {
  title?: string;
  description?: string | null;
  category?: string | null;
  priority?: TaskPriority | null;
  tags?: string[];
  estimatedEffort?: number | null;
  status?: TaskStatus;
}

/**
 * Modal-style task editor. Fulfills REQ-FS-FE-002 (Create, edit, and
 * delete tasks) on the dashboard side — the API already exposes
 * `PUT /tasks/:id` (REQ-FS-API-003) and `TaskService.update` is wired
 * up; this component is the missing UI affordance.
 *
 * Design choices:
 *   - Modal (overlay) rather than inline-on-card: the card is too
 *     narrow to comfortably edit title + description + tags, and an
 *     inline form would force every other card to re-flow.
 *   - Free-form `category` text input: `Task.category` is `string |
 *     null` server-side, populated by Smart Categorization and chat
 *     intents with values like "Engineering" / "Operations" — locking
 *     the editor to Work/Personal/Other would silently drop those.
 *   - Emits a diff payload (only touched fields) so the API call
 *     stays minimal and the audit log records only real changes.
 */
@Component({
  selector: 'app-task-edit-modal',
  standalone: true,
  imports: [FormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './task-edit-modal.component.html',
})
export class TaskEditModalComponent implements OnInit {
  readonly task = input.required<Task>();
  readonly submitting = input<boolean>(false);
  readonly errorMessage = input<string | null>(null);

  @Output() readonly save = new EventEmitter<TaskEditPayload>();
  @Output() readonly dismiss = new EventEmitter<void>();

  protected readonly priorities = PRIORITIES;
  protected readonly statuses = STATUSES;

  /**
   * Local edit buffer — initialized from the input task on first
   * read and mutated by the form controls. Using a computed
   * `initial` snapshot keeps the diff calculation honest: even if
   * the parent re-pushes the same task reference, we still know
   * which fields changed.
   */
  protected readonly initial = computed(() => snapshot(this.task()));

  protected titleDraft = '';
  protected descriptionDraft = '';
  protected categoryDraft = '';
  protected priorityDraft: TaskPriority | '' = '';
  protected tagsDraft = '';
  protected effortDraft: number | null = null;
  protected statusDraft: TaskStatus = 'todo';
  protected formError: string | null = null;

  ngOnInit(): void {
    // The parent renders this component inside an `@if (editingTask())`
    // block, so each open-edit lifecycle gets a fresh instance —
    // hydrating once at init is sufficient and avoids the
    // re-hydrate-clobbers-draft trap a long-lived modal would have.
    const snap = this.initial();
    this.titleDraft = snap.title;
    this.descriptionDraft = snap.description ?? '';
    this.categoryDraft = snap.category ?? '';
    this.priorityDraft = snap.priority ?? '';
    this.tagsDraft = snap.tags.join(', ');
    this.effortDraft = snap.estimatedEffort;
    this.statusDraft = snap.status;
  }

  @HostListener('document:keydown.escape')
  onEscape(): void {
    if (!this.submitting()) this.dismiss.emit();
  }

  onBackdropClick(event: MouseEvent): void {
    // Only close when the click lands on the backdrop itself — clicks
    // bubbling up from form controls inside the dialog must not close
    // the modal.
    if (!this.submitting() && event.target === event.currentTarget) {
      this.dismiss.emit();
    }
  }

  onSubmit(): void {
    if (this.submitting()) return;
    const trimmedTitle = this.titleDraft.trim();
    if (trimmedTitle.length === 0) {
      this.formError = 'Title is required.';
      return;
    }
    this.formError = null;

    const snap = this.initial();
    const payload: TaskEditPayload = {};

    if (trimmedTitle !== snap.title) payload.title = trimmedTitle;

    const desc = this.descriptionDraft.trim();
    const normalizedDesc = desc.length === 0 ? null : desc;
    if (normalizedDesc !== snap.description) {
      payload.description = normalizedDesc;
    }

    const cat = this.categoryDraft.trim();
    const normalizedCat = cat.length === 0 ? null : cat;
    if (normalizedCat !== snap.category) payload.category = normalizedCat;

    const normalizedPriority: TaskPriority | null =
      this.priorityDraft === '' ? null : this.priorityDraft;
    if (normalizedPriority !== snap.priority) {
      payload.priority = normalizedPriority;
    }

    const tags = parseTags(this.tagsDraft);
    if (!tagsEqual(tags, snap.tags)) payload.tags = tags;

    const effort =
      this.effortDraft === null || Number.isNaN(this.effortDraft)
        ? null
        : this.effortDraft;
    if (effort !== snap.estimatedEffort) payload.estimatedEffort = effort;

    if (this.statusDraft !== snap.status) payload.status = this.statusDraft;

    // No-op edit: just close the modal — sending an empty PUT would
    // bump `updatedAt` server-side for no user-visible reason.
    if (Object.keys(payload).length === 0) {
      this.dismiss.emit();
      return;
    }

    this.save.emit(payload);
  }

  onCancelClick(): void {
    if (!this.submitting()) this.dismiss.emit();
  }
}

interface TaskSnapshot {
  title: string;
  description: string | null;
  category: string | null;
  priority: TaskPriority | null;
  tags: readonly string[];
  estimatedEffort: number | null;
  status: TaskStatus;
}

function snapshot(t: Task): TaskSnapshot {
  return {
    title: t.title,
    description: t.description,
    category: t.category,
    priority: t.priority,
    tags: t.tags,
    estimatedEffort: t.estimatedEffort,
    status: t.status,
  };
}

function parseTags(raw: string): string[] {
  return raw
    .split(',')
    .map((s) => s.trim())
    .filter((s) => s.length > 0);
}

function tagsEqual(a: readonly string[], b: readonly string[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}
