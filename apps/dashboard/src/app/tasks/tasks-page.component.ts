import { CdkDrag, CdkDragDrop, CdkDropList } from '@angular/cdk/drag-drop';
import {
  ChangeDetectionStrategy,
  Component,
  OnInit,
  computed,
  inject,
  signal,
} from '@angular/core';
import type {
  CreateTaskDto,
  Task,
  TaskPriority,
  TaskSearchResult,
  TaskSearchMode,
  TaskStatus,
} from '@turbo-vets-init/data';
import { AuthService } from '../auth/auth.service';
import {
  CreateTaskFormComponent,
  type CreateTaskPayload,
} from './create-task-form.component';
import {
  SearchBarComponent,
  type SearchEvent,
} from './search-bar.component';
import { TaskCardComponent } from './task-card.component';
import {
  TaskEditModalComponent,
  type TaskEditPayload,
} from './task-edit-modal.component';
import { buildUpdateDto } from './task-edit.helpers';
import { TaskDeleteConfirmModalComponent } from './task-delete-confirm-modal.component';
import { TaskService } from './task.service';

/**
 * Sentinel filter value for tasks whose `category` is `null`. Distinct
 * from `'all'` and from any string a user might type into the
 * free-form category field, so it can be safely round-tripped through
 * the `<select>` `value` without colliding.
 */
const FILTER_UNCATEGORIZED = '__none__';

const STATUS_CYCLE: Record<Task['status'], Task['status']> = {
  todo: 'in_progress',
  in_progress: 'done',
  done: 'todo',
};

type TaskSortOption =
  | 'updatedAt_desc'
  | 'createdAt_desc'
  | 'priority_desc'
  | 'status'
  | 'title_asc';

type TaskLane = {
  status: TaskStatus;
  title: string;
  emptyText: string;
};

type TaskLaneView = TaskLane & {
  id: string;
  tasks: readonly Task[];
};

const TASK_LANES: readonly TaskLane[] = [
  {
    status: 'todo',
    title: 'Todo',
    emptyText: 'No todo tasks.',
  },
  {
    status: 'in_progress',
    title: 'In Progress',
    emptyText: 'No tasks in progress.',
  },
  {
    status: 'done',
    title: 'Done',
    emptyText: 'No completed tasks.',
  },
];

const DROP_LIST_IDS: Record<TaskStatus, string> = {
  todo: 'task-lane-drop-todo',
  in_progress: 'task-lane-drop-in_progress',
  done: 'task-lane-drop-done',
};

const SORT_OPTIONS: ReadonlyArray<{ value: TaskSortOption; label: string }> = [
  { value: 'updatedAt_desc', label: 'Updated newest' },
  { value: 'createdAt_desc', label: 'Created newest' },
  { value: 'priority_desc', label: 'Priority high-to-low' },
  { value: 'status', label: 'Status' },
  { value: 'title_asc', label: 'Title A-Z' },
];

const PRIORITY_RANK: Record<TaskPriority, number> = {
  high: 3,
  medium: 2,
  low: 1,
};

const STATUS_RANK: Record<Task['status'], number> = {
  todo: 1,
  in_progress: 2,
  done: 3,
};

/**
 * Tasks page — host for the search bar, create form, filter, and task
 * grid. Issue 05b refactor: behavior is unchanged from the issue 05
 * monolith, but the form / cards / search bar are extracted into child
 * components so issues 09 (search), 11 (categorization chips), and
 * downstream UI work can plug in via slot contracts rather than
 * touching the page component.
 *
 * Issue 09 plugs the search bar's `(search)` output into the
 * `/tasks/search` API call. When a search is active the grid renders
 * the matching `TaskSearchResult` rows (with score badges in semantic
 * mode); when the user clears the input the page falls back to the
 * cached unfiltered list — there is no extra `/tasks` round-trip.
 */
@Component({
  selector: 'app-tasks-page',
  standalone: true,
  imports: [
    CdkDropList,
    CdkDrag,
    SearchBarComponent,
    CreateTaskFormComponent,
    TaskCardComponent,
    TaskEditModalComponent,
    TaskDeleteConfirmModalComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './tasks-page.component.html',
})
export class TasksPageComponent implements OnInit {
  private readonly tasksApi = inject(TaskService);
  private readonly auth = inject(AuthService);

  protected readonly UNCATEGORIZED = FILTER_UNCATEGORIZED;
  protected readonly lanes = TASK_LANES;
  protected readonly dropListIds = TASK_LANES.map(
    (lane) => DROP_LIST_IDS[lane.status],
  );
  protected readonly sortOptions = SORT_OPTIONS;
  protected readonly tasks = signal<Task[]>([]);
  /**
   * Filter sentinel: `'all'` (show everything), `'__none__'` (only
   * tasks with `category === null`), or any concrete category string
   * the user has typed/accepted. The dropdown options are derived
   * from `tasks()` rather than a hardcoded vocabulary, so categories
   * emitted by smart-categorization or the chat intent flow (e.g.
   * "Engineering", "Operations") are first-class.
   */
  protected readonly filterCategory = signal<string>('all');
  protected readonly sortBy = signal<TaskSortOption>('updatedAt_desc');
  protected readonly editingTask = signal<Task | null>(null);
  protected readonly editSaving = signal(false);
  protected readonly editError = signal<string | null>(null);
  protected readonly deletingTask = signal<Task | null>(null);
  protected readonly deleteSaving = signal(false);
  protected readonly deleteError = signal<string | null>(null);
  protected readonly loading = signal(false);
  protected readonly creating = signal(false);
  protected readonly loadError = signal<string | null>(null);
  protected readonly boardError = signal<string | null>(null);
  protected readonly canMutate = computed(() => {
    const role = this.auth.getClaims()?.role;
    return role === 'Owner' || role === 'Admin';
  });
  /**
   * `null` when no search is active — the grid falls back to `tasks()`.
   * A non-null array (possibly empty) means the user has typed a query
   * and the grid renders these rows verbatim, including any per-row
   * `score` for semantic-mode results.
   */
  protected readonly searchResults = signal<TaskSearchResult[] | null>(null);
  protected readonly searchMode = signal<TaskSearchMode>('keyword');
  protected readonly searchError = signal<string | null>(null);
  /**
   * Monotonic request-token used to drop stale responses. Each
   * `onSearch` call (including the clear-event path) bumps the token;
   * a subscription's `next`/`error` handlers compare their captured
   * token against the current `searchSeq` and silently bail if they no
   * longer match — i.e., a slower response that arrives after a newer
   * query, mode flip, or clear-event will not overwrite the visible
   * state.
   */
  private searchSeq = 0;

  protected readonly visibleTasks = computed<readonly Task[]>(() => {
    const filter = this.filterCategory();
    const results = this.searchResults();
    const source: readonly Task[] = results ?? this.tasks();
    const filtered =
      filter === 'all'
        ? source
        : filter === FILTER_UNCATEGORIZED
          ? source.filter((t) => t.category === null)
          : source.filter((t) => t.category === filter);
    return sortTasks(filtered, this.sortBy());
  });

  protected readonly searchActive = computed(() => this.searchResults() !== null);
  protected readonly dragDisabled = computed(
    () => !this.canMutate() || this.searchActive(),
  );

  protected readonly tasksByStatus = computed<readonly TaskLaneView[]>(() => {
    const visible = this.visibleTasks();
    return TASK_LANES.map((lane) => ({
      ...lane,
      id: DROP_LIST_IDS[lane.status],
      tasks: visible.filter((task) => task.status === lane.status),
    }));
  });

  /**
   * Dropdown options derived from the actual task list — sorted,
   * deduped, case-sensitive (categories are free-form strings). Adds
   * an "Uncategorized" sentinel entry only when at least one task
   * has `category === null`, so the dropdown doesn't show an empty
   * bucket. The unfiltered list is what we read from — using
   * `visibleTasks()` would cause the option list to collapse as the
   * user filters, which is jarring.
   */
  protected readonly availableCategories = computed<readonly string[]>(() => {
    const names = new Set<string>();
    let hasUncategorized = false;
    for (const t of this.tasks()) {
      if (t.category === null) {
        hasUncategorized = true;
      } else {
        names.add(t.category);
      }
    }
    const sorted = Array.from(names).sort((a, b) => a.localeCompare(b));
    return hasUncategorized ? [...sorted, FILTER_UNCATEGORIZED] : sorted;
  });

  /**
   * Per-task score lookup keyed by id, so the template can render a
   * score badge on cards that came from a semantic-mode response and
   * leave the badge slot empty for keyword-mode / unsearched lists.
   */
  protected readonly scoreById = computed<ReadonlyMap<string, number>>(() => {
    const results = this.searchResults();
    if (!results || this.searchMode() !== 'semantic') return new Map();
    const map = new Map<string, number>();
    for (const r of results) {
      map.set(r.id, r.score);
    }
    return map;
  });

  ngOnInit(): void {
    this.loadTasks();
  }

  onFilterChange(value: string): void {
    // Accept any string the dropdown can emit: `'all'`, the
    // uncategorized sentinel, or any concrete category present in
    // `availableCategories()`. Guarding by membership would force a
    // refresh hop whenever a new category is introduced mid-session
    // (e.g. via Smart Categorization or chat intent) — categories are
    // free-form strings server-side, so we mirror that here.
    this.filterCategory.set(value);
  }

  onSortChange(value: string): void {
    if (isTaskSortOption(value)) this.sortBy.set(value);
  }

  onEdit(task: Task): void {
    this.editError.set(null);
    this.editSaving.set(false);
    this.editingTask.set(task);
  }

  onEditCancel(): void {
    if (this.editSaving()) return;
    this.editingTask.set(null);
    this.editError.set(null);
  }

  onEditSave(payload: TaskEditPayload): void {
    const target = this.editingTask();
    if (!target) return;
    const dto = buildUpdateDto(payload);
    this.editSaving.set(true);
    this.editError.set(null);
    this.tasksApi.update(target.id, dto).subscribe({
      next: (updated) => {
        this.replaceTask(updated);
        this.editingTask.set(null);
        this.editSaving.set(false);
      },
      error: () => {
        this.editSaving.set(false);
        this.editError.set('Could not save changes. Try again.');
      },
    });
  }

  onSearch(event: SearchEvent): void {
    // Bump the seq FIRST so any in-flight responses are invalidated, even
    // for the clear-event path — without this bump, a slow request from
    // before the clear could land afterwards and repopulate the grid.
    const seq = ++this.searchSeq;
    if (event === null) {
      this.searchResults.set(null);
      this.searchError.set(null);
      return;
    }
    this.searchMode.set(event.mode);
    this.searchError.set(null);
    this.tasksApi.search(event.q, event.mode).subscribe({
      next: (rows) => {
        if (seq !== this.searchSeq) return;
        this.searchResults.set(rows);
      },
      error: () => {
        if (seq !== this.searchSeq) return;
        this.searchResults.set([]);
        this.searchError.set('Search failed. Please retry.');
      },
    });
  }

  scoreFor(task: Task): number | null {
    const score = this.scoreById().get(task.id);
    return score === undefined ? null : score;
  }

  onDrop(event: CdkDragDrop<TaskStatus, TaskStatus, Task>): void {
    if (this.dragDisabled()) return;
    const task = event.item.data;
    const targetStatus = event.container.data;
    const previousStatus = event.previousContainer.data;
    if (!task || previousStatus === targetStatus || task.status === targetStatus) {
      return;
    }

    this.boardError.set(null);
    this.tasksApi.update(task.id, { status: targetStatus }).subscribe({
      next: (updated) => {
        this.replaceTask(updated);
      },
      error: () => {
        this.boardError.set('Could not move task. Try again.');
      },
    });
  }

  onCreate(payload: CreateTaskPayload): void {
    this.creating.set(true);
    this.tasksApi.create(buildCreateDto(payload)).subscribe({
      next: (task) => {
        this.tasks.update((current) => [...current, task]);
        this.creating.set(false);
      },
      error: () => this.creating.set(false),
    });
  }

  cycleStatus(task: Task): void {
    this.tasksApi.update(task.id, { status: STATUS_CYCLE[task.status] }).subscribe({
      next: (updated) => {
        this.replaceTask(updated);
      },
    });
  }

  deleteTask(task: Task): void {
    this.deleteError.set(null);
    this.deleteSaving.set(false);
    this.deletingTask.set(task);
  }

  onDeleteCancel(): void {
    if (this.deleteSaving()) return;
    this.deletingTask.set(null);
    this.deleteError.set(null);
  }

  onDeleteConfirm(task: Task): void {
    this.deleteSaving.set(true);
    this.deleteError.set(null);
    this.tasksApi.remove(task.id).subscribe({
      next: () => {
        this.removeTask(task.id);
        if (this.editingTask()?.id === task.id) this.editingTask.set(null);
        this.deletingTask.set(null);
        this.deleteSaving.set(false);
      },
      error: () => {
        this.deleteSaving.set(false);
        this.deleteError.set('Could not delete task. Try again.');
      },
    });
  }

  private loadTasks(): void {
    this.loading.set(true);
    this.loadError.set(null);
    this.tasksApi.list().subscribe({
      next: (tasks) => {
        this.tasks.set(tasks);
        this.loading.set(false);
      },
      error: () => {
        this.loading.set(false);
        this.loadError.set('Failed to load tasks. Please retry.');
      },
    });
  }

  private replaceTask(updated: Task): void {
    this.tasks.update((current) =>
      current.map((t) => (t.id === updated.id ? updated : t)),
    );
    this.searchResults.update((current) =>
      current?.map((t) =>
        t.id === updated.id ? ({ ...t, ...updated } as TaskSearchResult) : t,
      ) ?? null,
    );
  }

  private removeTask(id: string): void {
    this.tasks.update((current) => current.filter((t) => t.id !== id));
    this.searchResults.update((current) =>
      current?.filter((t) => t.id !== id) ?? null,
    );
  }
}

/**
 * Translate the form's `CreateTaskPayload` into a `CreateTaskDto`. The
 * categorization chips speak the user-facing capitalized priority + the
 * T-shirt-effort vocabulary; the Task model speaks lowercase priority +
 * a numeric `estimatedEffort`. Mapping happens here so back-end contract
 * stays single-sourced and the chip vocabulary stays human-friendly.
 *
 * Without chips: only `{title, category}` is forwarded — preserves the
 * back-compat shape the issue 05 tests assert.
 */
function buildCreateDto(payload: CreateTaskPayload): CreateTaskDto {
  const dto: CreateTaskDto = {
    title: payload.title,
    category: payload.category,
  };
  if (payload.description !== undefined) dto.description = payload.description;
  if (payload.priority !== undefined) {
    const lower = payload.priority.toLowerCase();
    if (lower === 'low' || lower === 'medium' || lower === 'high') {
      dto.priority = lower as TaskPriority;
    }
  }
  if (payload.tags !== undefined && payload.tags.length > 0) {
    dto.tags = payload.tags;
  }
  if (payload.estimatedEffort !== undefined) {
    dto.estimatedEffort = effortLabelToNumber(payload.estimatedEffort);
  }
  return dto;
}

const EFFORT_BY_LABEL: Record<string, number> = {
  XS: 1,
  S: 2,
  M: 3,
  L: 5,
  XL: 8,
};

function effortLabelToNumber(label: string): number {
  return EFFORT_BY_LABEL[label] ?? 1;
}

function isTaskSortOption(value: string): value is TaskSortOption {
  return SORT_OPTIONS.some((option) => option.value === value);
}

function sortTasks(
  source: readonly Task[],
  sortBy: TaskSortOption,
): readonly Task[] {
  const sorted = [...source];
  sorted.sort((a, b) => compareTasks(a, b, sortBy));
  return sorted;
}

function compareTasks(a: Task, b: Task, sortBy: TaskSortOption): number {
  switch (sortBy) {
    case 'createdAt_desc':
      return compareDateDesc(a.createdAt, b.createdAt);
    case 'priority_desc':
      return (
        priorityRank(b.priority) - priorityRank(a.priority) ||
        compareDateDesc(a.updatedAt, b.updatedAt)
      );
    case 'status':
      return (
        STATUS_RANK[a.status] - STATUS_RANK[b.status] ||
        compareDateDesc(a.updatedAt, b.updatedAt)
      );
    case 'title_asc':
      return compareTitle(a, b) || compareDateDesc(a.updatedAt, b.updatedAt);
    case 'updatedAt_desc':
      return compareDateDesc(a.updatedAt, b.updatedAt);
  }
}

function priorityRank(priority: TaskPriority | null): number {
  return priority ? PRIORITY_RANK[priority] : 0;
}

function compareTitle(a: Task, b: Task): number {
  return a.title.localeCompare(b.title, undefined, { sensitivity: 'base' });
}

function compareDateDesc(a: Date | string, b: Date | string): number {
  return toTime(b) - toTime(a);
}

function toTime(value: Date | string): number {
  const time = value instanceof Date ? value.getTime() : new Date(value).getTime();
  return Number.isFinite(time) ? time : 0;
}
