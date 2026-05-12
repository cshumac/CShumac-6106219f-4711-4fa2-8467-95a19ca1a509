import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { Role, Task, TaskSearchResult, TaskStatus } from '@turbo-vets-init/data';
import type { CdkDragDrop } from '@angular/cdk/drag-drop';
import { JWT_STORAGE_KEY } from '../auth/auth.service';
import { TasksPageComponent } from './tasks-page.component';

function makeTask(id: string, overrides: Partial<Task> = {}): Task {
  return {
    id,
    title: `Task ${id}`,
    description: null,
    category: 'Work',
    priority: 'medium',
    tags: [],
    estimatedEffort: null,
    status: 'todo',
    assigneeId: null,
    orgId: 'org-a',
    createdById: 'u1',
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-01T00:00:00Z'),
    ...overrides,
  };
}

describe('TasksPageComponent (was TasksListComponent in issue 05)', () => {
  let fixture: ComponentFixture<TasksPageComponent>;
  let component: TasksPageComponent;
  let http: HttpTestingController;

  function encodeJwtSegment(value: unknown): string {
    return btoa(JSON.stringify(value))
      .replace(/\+/g, '-')
      .replace(/\//g, '_')
      .replace(/=+$/g, '');
  }

  function jwtForRole(role: Role): string {
    return [
      encodeJwtSegment({ alg: 'HS256', typ: 'JWT' }),
      encodeJwtSegment({
        sub: 'u1',
        email: `${role.toLowerCase()}@a.org`,
        role,
        orgId: 'org-a',
      }),
      'signature',
    ].join('.');
  }

  async function init(
    initialTasks: Task[],
    role: Role = 'Owner',
  ): Promise<void> {
    localStorage.setItem(JWT_STORAGE_KEY, jwtForRole(role));
    await TestBed.configureTestingModule({
      imports: [TasksPageComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        provideRouter([{ path: 'tasks/:id', children: [] }]),
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(TasksPageComponent);
    component = fixture.componentInstance;
    http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    await fixture.whenStable();
    http.expectOne('/tasks').flush(initialTasks);
    await fixture.whenStable();
    fixture.detectChanges();
  }

  afterEach(() => {
    if (http) http.verify();
    localStorage.removeItem(JWT_STORAGE_KEY);
  });

  function el<T extends Element>(selector: string): T {
    const found = (fixture.nativeElement as HTMLElement).querySelector<T>(
      selector,
    );
    if (!found) throw new Error(`Element not found: ${selector}`);
    return found;
  }

  describe('initial render (AC4)', () => {
    it('GET /tasks fires on init', async () => {
      await init([]);
      // expectOne already verified inside init
      expect(component).toBeTruthy();
    });

    it('renders one card per task', async () => {
      await init([
        makeTask('1', { title: 'Buy milk', category: 'Personal' }),
        makeTask('2', { title: 'Ship feature', category: 'Work' }),
      ]);
      const cards = (fixture.nativeElement as HTMLElement).querySelectorAll(
        '[data-testid="task-card"]',
      );
      expect(cards.length).toBe(2);
      expect(cards[0].textContent).toContain('Buy milk');
      expect(cards[1].textContent).toContain('Ship feature');
    });

    it('shows an empty state when no tasks exist', async () => {
      await init([]);
      const empty = (fixture.nativeElement as HTMLElement).querySelector(
        '[data-testid="tasks-empty"]',
      );
      expect(empty).toBeTruthy();
    });
  });

  describe('responsive layout (AC5)', () => {
    it('kanban board uses mobile-first responsive Tailwind classes', async () => {
      await init([makeTask('1')]);
      const grid = (fixture.nativeElement as HTMLElement).querySelector(
        '[data-testid="tasks-grid"]',
      );
      expect(grid).toBeTruthy();
      const cls = grid?.getAttribute('class') ?? '';
      expect(cls).toMatch(/grid-cols-1/);
      expect(cls).toMatch(/lg:grid-cols-3/);
    });

    it('interactive controls meet the 44px tap-target minimum (literal or via tv-tap-target token)', async () => {
      await init([makeTask('1')]);
      const root = fixture.nativeElement as HTMLElement;
      const buttons = root.querySelectorAll(
        'button, input, select, [role="button"]',
      );
      expect(buttons.length).toBeGreaterThan(0);
      buttons.forEach((b) => {
        // Issue 05b introduces .tv-tap-target as the semantic token for the
        // 44px floor; older controls still use the literal class. Either is
        // acceptable — the contract is the height, not the class spelling.
        const cls = (b as HTMLElement).getAttribute('class') ?? '';
        expect(cls).toMatch(/(min-h-\[44px\]|tv-tap-target)/);
      });
    });
  });

  describe('kanban drag-and-drop status changes (AC6)', () => {
    function dropEvent(
      task: Task,
      previousStatus: TaskStatus,
      targetStatus: TaskStatus,
    ): CdkDragDrop<TaskStatus, TaskStatus, Task> {
      return {
        item: { data: task },
        previousContainer: { data: previousStatus },
        container: { data: targetStatus },
      } as CdkDragDrop<TaskStatus, TaskStatus, Task>;
    }

    it('renders three workflow lanes with tasks grouped by status', async () => {
      await init([
        makeTask('todo', { title: 'Plan work', status: 'todo' }),
        makeTask('doing', { title: 'Build work', status: 'in_progress' }),
        makeTask('done', { title: 'Ship work', status: 'done' }),
      ]);
      const root = fixture.nativeElement as HTMLElement;
      expect(root.querySelector('[data-testid="task-lane-todo"]')?.textContent).toContain(
        'Plan work',
      );
      expect(
        root.querySelector('[data-testid="task-lane-in_progress"]')?.textContent,
      ).toContain('Build work');
      expect(root.querySelector('[data-testid="task-lane-done"]')?.textContent).toContain(
        'Ship work',
      );
    });

    it('cross-lane drop persists the target status and moves the card after success', async () => {
      const task = makeTask('a', { title: 'Move me', status: 'todo' });
      await init([task]);
      component.onDrop(dropEvent(task, 'todo', 'in_progress'));
      const req = http.expectOne((r) => r.method === 'PUT' && r.url === '/tasks/a');
      expect(req.request.body).toEqual({ status: 'in_progress' });
      expect(component.tasks().find((t) => t.id === 'a')?.status).toBe('todo');
      req.flush({ ...task, status: 'in_progress' });
      fixture.detectChanges();
      await fixture.whenStable();
      expect(component.tasks().find((t) => t.id === 'a')?.status).toBe(
        'in_progress',
      );
      expect(
        (fixture.nativeElement as HTMLElement).querySelector(
          '[data-testid="task-lane-in_progress"]',
        )?.textContent,
      ).toContain('Move me');
    });

    it('failed cross-lane drop keeps the task in its original lane and shows an error', async () => {
      const task = makeTask('a', { title: 'Still todo', status: 'todo' });
      await init([task]);
      component.onDrop(dropEvent(task, 'todo', 'done'));
      http.expectOne('/tasks/a').flush(
        { error: 'boom' },
        { status: 500, statusText: 'Server Error' },
      );
      await fixture.whenStable();
      fixture.detectChanges();
      expect(component.tasks().find((t) => t.id === 'a')?.status).toBe('todo');
      expect(el<HTMLElement>('[data-testid="task-board-error"]').textContent).toContain(
        'Could not move task.',
      );
      expect(
        (fixture.nativeElement as HTMLElement).querySelector(
          '[data-testid="task-lane-todo"]',
        )?.textContent,
      ).toContain('Still todo');
    });

    it('same-lane drop is a no-op and does not claim persistent ordering', async () => {
      const task = makeTask('a', { status: 'todo' });
      await init([task]);
      component.onDrop(dropEvent(task, 'todo', 'todo'));
      http.expectNone((r) => r.method === 'PUT');
      expect(component.tasks().map((t) => t.id)).toEqual(['a']);
    });

    it('search mode disables drag/drop because result order is evidence-ranked', async () => {
      const task = makeTask('a', { title: 'Original', status: 'todo' });
      await init([task]);
      component.onSearch({ q: 'auth', mode: 'semantic' });
      await fixture.whenStable();
      http
        .expectOne((r) => r.method === 'GET' && r.url === '/tasks/search')
        .flush([{ ...task, score: 0.9, mode: 'semantic' }]);
      await fixture.whenStable();
      fixture.detectChanges();

      component.onDrop(dropEvent(task, 'todo', 'done'));
      http.expectNone((r) => r.method === 'PUT');
      expect(component.dragDisabled()).toBe(true);
    });

    it('viewer mode renders a read-only board with mutation controls hidden', async () => {
      await init([makeTask('a', { title: 'Read only' })], 'Viewer');
      const root = fixture.nativeElement as HTMLElement;
      expect(root.querySelector('[data-testid="new-task-title"]')).toBeNull();
      expect(root.querySelector('[data-testid="cycle-status-a"]')).toBeNull();
      expect(root.querySelector('[data-testid="edit-task-a"]')).toBeNull();
      expect(root.querySelector('[data-testid="delete-task-a"]')).toBeNull();
      expect(root.querySelector('[data-testid="view-task-a"]')).toBeTruthy();
      expect(el<HTMLElement>('[data-testid="task-card"]').getAttribute('aria-disabled')).toBe(
        'true',
      );
    });
  });

  describe('sorting', () => {
    it('defaults to updatedAt descending without mutating the source array', async () => {
      await init([
        makeTask('old', {
          title: 'Old',
          updatedAt: new Date('2026-01-01T00:00:00Z'),
        }),
        makeTask('new', {
          title: 'New',
          updatedAt: new Date('2026-01-03T00:00:00Z'),
        }),
        makeTask('mid', {
          title: 'Mid',
          updatedAt: new Date('2026-01-02T00:00:00Z'),
        }),
      ]);

      expect(component.visibleTasks().map((t) => t.id)).toEqual([
        'new',
        'mid',
        'old',
      ]);
      expect(component.tasks().map((t) => t.id)).toEqual(['old', 'new', 'mid']);
    });

    it('sort controls support createdAt, priority, status, and title after filtering', async () => {
      await init([
        makeTask('b', {
          title: 'Beta',
          category: 'Work',
          priority: 'low',
          status: 'done',
          createdAt: new Date('2026-01-01T00:00:00Z'),
          updatedAt: new Date('2026-01-01T00:00:00Z'),
        }),
        makeTask('a', {
          title: 'Alpha',
          category: 'Work',
          priority: 'high',
          status: 'todo',
          createdAt: new Date('2026-01-03T00:00:00Z'),
          updatedAt: new Date('2026-01-01T00:00:00Z'),
        }),
        makeTask('other', {
          title: 'Other',
          category: 'Personal',
          priority: 'medium',
          status: 'in_progress',
        }),
      ]);
      const filter = el<HTMLSelectElement>('[data-testid="filter-category"]');
      const sort = el<HTMLSelectElement>('[data-testid="task-sort"]');
      filter.value = 'Work';
      filter.dispatchEvent(new Event('change'));

      sort.value = 'createdAt_desc';
      sort.dispatchEvent(new Event('change'));
      fixture.detectChanges();
      expect(component.visibleTasks().map((t) => t.id)).toEqual(['a', 'b']);

      sort.value = 'priority_desc';
      sort.dispatchEvent(new Event('change'));
      fixture.detectChanges();
      expect(component.visibleTasks().map((t) => t.id)).toEqual(['a', 'b']);

      sort.value = 'status';
      sort.dispatchEvent(new Event('change'));
      fixture.detectChanges();
      expect(component.visibleTasks().map((t) => t.id)).toEqual(['a', 'b']);

      sort.value = 'title_asc';
      sort.dispatchEvent(new Event('change'));
      fixture.detectChanges();
      expect(component.visibleTasks().map((t) => t.id)).toEqual(['a', 'b']);
      expect(component.visibleTasks().some((t) => t.id === 'other')).toBe(false);
    });

    it('applies sorting to search results after the search response arrives', async () => {
      await init([]);
      const sort = el<HTMLSelectElement>('[data-testid="task-sort"]');
      sort.value = 'title_asc';
      sort.dispatchEvent(new Event('change'));
      component.onSearch({ q: 'work', mode: 'keyword' });
      await fixture.whenStable();
      http
        .expectOne((r) => r.method === 'GET' && r.url === '/tasks/search')
        .flush([
          { ...makeTask('z', { title: 'Zulu' }), score: 1, mode: 'keyword' },
          { ...makeTask('a', { title: 'Alpha' }), score: 1, mode: 'keyword' },
        ]);
      await fixture.whenStable();
      fixture.detectChanges();

      expect(component.visibleTasks().map((t) => t.id)).toEqual(['a', 'z']);
    });
  });

  describe('create + categorize + filter (AC7)', () => {
    it('on form submit POSTs /tasks with category and refreshes the list', async () => {
      await init([]);
      const titleInput = el<HTMLInputElement>('[data-testid="new-task-title"]');
      titleInput.value = 'Write report';
      titleInput.dispatchEvent(new Event('input'));
      const select = el<HTMLSelectElement>('[data-testid="new-task-category"]');
      select.value = 'Personal';
      select.dispatchEvent(new Event('change'));
      await fixture.whenStable();
      fixture.detectChanges();

      el<HTMLFormElement>('[data-testid="new-task-form"]').dispatchEvent(
        new Event('submit', { bubbles: true, cancelable: true }),
      );
      await fixture.whenStable();

      const req = http.expectOne((r) => r.method === 'POST' && r.url === '/tasks');
      expect(req.request.body).toEqual({
        title: 'Write report',
        category: 'Personal',
      });
      const created = makeTask('new', {
        title: 'Write report',
        category: 'Personal',
      });
      req.flush(created);

      await fixture.whenStable();
      fixture.detectChanges();
      const cards = (fixture.nativeElement as HTMLElement).querySelectorAll(
        '[data-testid="task-card"]',
      );
      expect(cards.length).toBe(1);
      expect(cards[0].textContent).toContain('Write report');
    });

    it('selecting a category filter narrows the visible task list', async () => {
      await init([
        makeTask('1', { title: 'W1', category: 'Work' }),
        makeTask('2', { title: 'P1', category: 'Personal' }),
        makeTask('3', { title: 'W2', category: 'Work' }),
      ]);
      const filter = el<HTMLSelectElement>('[data-testid="filter-category"]');
      filter.value = 'Personal';
      filter.dispatchEvent(new Event('change'));
      await fixture.whenStable();
      fixture.detectChanges();

      const titles = Array.from(
        (fixture.nativeElement as HTMLElement).querySelectorAll(
          '[data-testid="task-card"]',
        ),
      ).map((c) => (c.textContent ?? '').trim());
      expect(titles.some((t) => t.includes('P1'))).toBe(true);
      expect(titles.some((t) => t.includes('W1'))).toBe(false);
      expect(titles.some((t) => t.includes('W2'))).toBe(false);
    });

    it('dropdown options are derived from the actual task categories — no hardcoded vocab dropping LLM-emitted categories', async () => {
      // Mixed bag: a Smart-Categorization category ("Engineering")
      // alongside one of the canonical create-form values ("Personal").
      // The pre-fix code hardcoded Work/Personal/Other and made
      // "Engineering" tasks vanish when selected — the dropdown didn't
      // even offer them. Asserting both that the option is present and
      // that filtering by it keeps the matching cards visible.
      await init([
        makeTask('1', { title: 'API hardening', category: 'Engineering' }),
        makeTask('2', { title: 'Buy milk', category: 'Personal' }),
      ]);
      const filter = el<HTMLSelectElement>('[data-testid="filter-category"]');
      const optionValues = Array.from(filter.options).map((o) => o.value);
      expect(optionValues).toEqual(
        expect.arrayContaining(['all', 'Engineering', 'Personal']),
      );

      filter.value = 'Engineering';
      filter.dispatchEvent(new Event('change'));
      await fixture.whenStable();
      fixture.detectChanges();
      const titles = Array.from(
        (fixture.nativeElement as HTMLElement).querySelectorAll(
          '[data-testid="task-card"]',
        ),
      ).map((c) => (c.textContent ?? '').trim());
      expect(titles.some((t) => t.includes('API hardening'))).toBe(true);
      expect(titles.some((t) => t.includes('Buy milk'))).toBe(false);
    });

    it('exposes an "Uncategorized" bucket when (and only when) at least one task has category=null', async () => {
      await init([
        makeTask('1', { title: 'Has category', category: 'Work' }),
        makeTask('2', { title: 'No category', category: null }),
      ]);
      const filter = el<HTMLSelectElement>('[data-testid="filter-category"]');
      const uncategorizedOpt = Array.from(filter.options).find(
        (o) => o.textContent?.trim() === 'Uncategorized',
      );
      if (!uncategorizedOpt) {
        throw new Error('expected an "Uncategorized" option in the filter');
      }

      filter.value = uncategorizedOpt.value;
      filter.dispatchEvent(new Event('change'));
      await fixture.whenStable();
      fixture.detectChanges();
      const titles = Array.from(
        (fixture.nativeElement as HTMLElement).querySelectorAll(
          '[data-testid="task-card"]',
        ),
      ).map((c) => (c.textContent ?? '').trim());
      expect(titles.some((t) => t.includes('No category'))).toBe(true);
      expect(titles.some((t) => t.includes('Has category'))).toBe(false);
    });

    it('does NOT render an Uncategorized bucket when every task has a non-null category', async () => {
      await init([
        makeTask('1', { category: 'Work' }),
        makeTask('2', { category: 'Personal' }),
      ]);
      const filter = el<HTMLSelectElement>('[data-testid="filter-category"]');
      const uncategorized = Array.from(filter.options).find(
        (o) => o.textContent?.trim() === 'Uncategorized',
      );
      expect(uncategorized).toBeUndefined();
    });
  });

  describe('per-task editing (REQ-FS-FE-002)', () => {
    it('clicking Edit opens the edit modal pre-filled with the task fields', async () => {
      await init([
        makeTask('a', {
          title: 'Original',
          description: 'desc',
          category: 'Work',
          priority: 'medium',
          tags: ['x', 'y'],
        }),
      ]);
      el<HTMLButtonElement>('[data-testid="edit-task-a"]').click();
      await fixture.whenStable();
      fixture.detectChanges();

      const modal = (fixture.nativeElement as HTMLElement).querySelector(
        '[data-testid="task-edit-modal"]',
      );
      expect(modal).toBeTruthy();
      const titleInput = el<HTMLInputElement>('[data-testid="task-edit-title"]');
      expect(titleInput.value).toBe('Original');
      const categoryInput = el<HTMLInputElement>(
        '[data-testid="task-edit-category"]',
      );
      expect(categoryInput.value).toBe('Work');
    });

    it('saving an edit PUTs /tasks/:id with only the changed fields and patches the local task', async () => {
      await init([
        makeTask('a', { title: 'Old title', category: 'Work', priority: 'medium' }),
      ]);
      el<HTMLButtonElement>('[data-testid="edit-task-a"]').click();
      await fixture.whenStable();
      fixture.detectChanges();

      // Change the title only — everything else stays.
      const titleInput = el<HTMLInputElement>('[data-testid="task-edit-title"]');
      titleInput.value = 'New title';
      titleInput.dispatchEvent(new Event('input'));
      await fixture.whenStable();

      el<HTMLFormElement>('[data-testid="task-edit-form"]').dispatchEvent(
        new Event('submit', { bubbles: true, cancelable: true }),
      );
      await fixture.whenStable();

      const req = http.expectOne(
        (r) => r.method === 'PUT' && r.url === '/tasks/a',
      );
      // Diff-only payload: title is the only field touched, so the
      // body must not carry priority/category/status etc.
      expect(req.request.body).toEqual({ title: 'New title' });

      req.flush(
        makeTask('a', { title: 'New title', category: 'Work', priority: 'medium' }),
      );
      await fixture.whenStable();
      fixture.detectChanges();

      // Modal closed, local list patched.
      expect(
        (fixture.nativeElement as HTMLElement).querySelector(
          '[data-testid="task-edit-modal"]',
        ),
      ).toBeNull();
      const card = el<HTMLElement>('[data-testid="task-card"]');
      expect(card.textContent).toContain('New title');
    });

    it('Cancel button closes the modal without firing a PUT', async () => {
      await init([makeTask('a', { title: 'Keep me' })]);
      el<HTMLButtonElement>('[data-testid="edit-task-a"]').click();
      await fixture.whenStable();
      fixture.detectChanges();

      el<HTMLButtonElement>('[data-testid="task-edit-cancel"]').click();
      await fixture.whenStable();
      fixture.detectChanges();

      expect(
        (fixture.nativeElement as HTMLElement).querySelector(
          '[data-testid="task-edit-modal"]',
        ),
      ).toBeNull();
      // No PUT fired during cancel.
      http.expectNone((r) => r.method === 'PUT');
    });
  });

  describe('delete (basic CRUD)', () => {
    it('delete button opens a confirmation modal; cancel is a no-op', async () => {
      await init([makeTask('a', { title: 'Gone' })]);
      const btn = el<HTMLButtonElement>('[data-testid="delete-task-a"]');
      btn.click();
      await fixture.whenStable();
      fixture.detectChanges();

      expect(
        (fixture.nativeElement as HTMLElement).querySelector(
          '[data-testid="task-delete-modal"]',
        ),
      ).toBeTruthy();
      el<HTMLButtonElement>('[data-testid="task-delete-cancel"]').click();
      await fixture.whenStable();
      fixture.detectChanges();

      http.expectNone((r) => r.method === 'DELETE');
      expect(
        (fixture.nativeElement as HTMLElement).querySelector(
          '[data-testid="task-delete-modal"]',
        ),
      ).toBeNull();
    });

    it('confirming delete removes the task after a successful DELETE', async () => {
      await init([makeTask('a', { title: 'Gone' })]);
      el<HTMLButtonElement>('[data-testid="delete-task-a"]').click();
      await fixture.whenStable();
      fixture.detectChanges();
      el<HTMLButtonElement>('[data-testid="task-delete-confirm"]').click();
      await fixture.whenStable();

      const req = http.expectOne('/tasks/a');
      expect(req.request.method).toBe('DELETE');
      req.flush(null);
      await fixture.whenStable();
      fixture.detectChanges();
      const remaining = (fixture.nativeElement as HTMLElement).querySelectorAll(
        '[data-testid="task-card"]',
      );
      expect(remaining.length).toBe(0);
    });

    it('keeps the delete modal open with an error when DELETE fails', async () => {
      await init([makeTask('a', { title: 'Still here' })]);
      el<HTMLButtonElement>('[data-testid="delete-task-a"]').click();
      await fixture.whenStable();
      fixture.detectChanges();
      el<HTMLButtonElement>('[data-testid="task-delete-confirm"]').click();
      await fixture.whenStable();

      http.expectOne('/tasks/a').flush(
        { error: 'boom' },
        { status: 500, statusText: 'Server Error' },
      );
      await fixture.whenStable();
      fixture.detectChanges();

      expect(
        (fixture.nativeElement as HTMLElement).querySelector(
          '[data-testid="task-delete-modal"]',
        ),
      ).toBeTruthy();
      expect(el<HTMLElement>('[data-testid="task-delete-error"]').textContent).toContain(
        'Could not delete task.',
      );
    });
  });

  describe('search wiring (issue 09)', () => {
    function makeSearchResult(
      id: string,
      score: number,
      mode: 'keyword' | 'semantic',
      overrides: Partial<Task> = {},
    ): TaskSearchResult {
      return { ...makeTask(id, overrides), score, mode };
    }

    it('semantic search via onSearch GETs /tasks/search?q=&mode=semantic and renders the matched cards', async () => {
      await init([makeTask('a', { title: 'Original task' })]);
      component.onSearch({ q: 'auth', mode: 'semantic' });
      await fixture.whenStable();

      const req = http.expectOne(
        (r) => r.method === 'GET' && r.url === '/tasks/search',
      );
      expect(req.request.params.get('q')).toBe('auth');
      expect(req.request.params.get('mode')).toBe('semantic');

      req.flush([
        makeSearchResult('hit-1', 0.87, 'semantic', { title: 'OAuth bug' }),
      ]);
      await fixture.whenStable();
      fixture.detectChanges();

      const cards = (fixture.nativeElement as HTMLElement).querySelectorAll(
        '[data-testid="task-card"]',
      );
      expect(cards.length).toBe(1);
      expect(cards[0].textContent).toContain('OAuth bug');
    });

    it('renders a similarity-score badge for each semantic-mode result card', async () => {
      await init([]);
      component.onSearch({ q: 'auth', mode: 'semantic' });
      await fixture.whenStable();
      http
        .expectOne((r) => r.method === 'GET' && r.url === '/tasks/search')
        .flush([
          makeSearchResult('s-1', 0.873, 'semantic', { title: 'OAuth bug' }),
        ]);
      await fixture.whenStable();
      fixture.detectChanges();

      const badge = (fixture.nativeElement as HTMLElement).querySelector(
        '[data-testid="task-score-badge"]',
      );
      expect(badge).toBeTruthy();
      expect(badge?.textContent).toContain('0.87');
    });

    it('does NOT render a score badge when results came from keyword mode', async () => {
      await init([]);
      component.onSearch({ q: 'milk', mode: 'keyword' });
      await fixture.whenStable();
      http
        .expectOne((r) => r.method === 'GET' && r.url === '/tasks/search')
        .flush([makeSearchResult('k-1', 1, 'keyword', { title: 'Buy milk' })]);
      await fixture.whenStable();
      fixture.detectChanges();

      const badge = (fixture.nativeElement as HTMLElement).querySelector(
        '[data-testid="task-score-badge"]',
      );
      expect(badge).toBeNull();
    });

    it('a `null` search event (user cleared the input) reverts the grid to the original task list with NO extra HTTP call', async () => {
      await init([
        makeTask('a', { title: 'Cached A' }),
        makeTask('b', { title: 'Cached B' }),
      ]);

      // First do a search…
      component.onSearch({ q: 'auth', mode: 'semantic' });
      await fixture.whenStable();
      http
        .expectOne((r) => r.method === 'GET' && r.url === '/tasks/search')
        .flush([makeSearchResult('s-1', 0.5, 'semantic', { title: 'Hit' })]);
      await fixture.whenStable();
      fixture.detectChanges();

      // …then clear it
      component.onSearch(null);
      await fixture.whenStable();
      fixture.detectChanges();

      const cards = (fixture.nativeElement as HTMLElement).querySelectorAll(
        '[data-testid="task-card"]',
      );
      const titles = Array.from(cards).map((c) => (c.textContent ?? '').trim());
      expect(titles.some((t) => t.includes('Cached A'))).toBe(true);
      expect(titles.some((t) => t.includes('Cached B'))).toBe(true);
      // No outstanding HTTP request fired by the clear path
      http.expectNone(
        (r) => r.method === 'GET' && r.url === '/tasks/search',
      );
    });

    it('an empty search-result set renders the dedicated "no matches" empty state (NOT the "no tasks yet" copy)', async () => {
      await init([makeTask('a', { title: 'Cached' })]);
      component.onSearch({ q: 'zzz', mode: 'keyword' });
      await fixture.whenStable();
      http
        .expectOne((r) => r.method === 'GET' && r.url === '/tasks/search')
        .flush([]);
      await fixture.whenStable();
      fixture.detectChanges();

      const root = fixture.nativeElement as HTMLElement;
      expect(root.querySelector('[data-testid="search-empty"]')).toBeTruthy();
      expect(root.querySelector('[data-testid="tasks-empty"]')).toBeNull();
    });

    it('stale-response race: a slow earlier search whose response arrives after a newer one is silently dropped — newer results win', async () => {
      await init([]);

      // Fire a slow first search; capture its request without flushing yet.
      component.onSearch({ q: 'first', mode: 'keyword' });
      await fixture.whenStable();
      const firstReq = http.match(
        (r) => r.method === 'GET' && r.url === '/tasks/search',
      )[0];
      expect(firstReq.request.params.get('q')).toBe('first');

      // Fire a newer search that the user submits before the first
      // response lands.
      component.onSearch({ q: 'second', mode: 'keyword' });
      await fixture.whenStable();
      const secondReq = http.match(
        (r) => r.method === 'GET' && r.url === '/tasks/search',
      )[0];
      expect(secondReq.request.params.get('q')).toBe('second');

      // Newer response lands first and populates the grid.
      const newerHits: TaskSearchResult[] = [
        {
          ...makeTask('newer', { title: 'Newer hit' }),
          score: 1,
          mode: 'keyword',
        },
      ];
      secondReq.flush(newerHits);
      await fixture.whenStable();
      fixture.detectChanges();
      expect(component.visibleTasks().map((t) => t.id)).toEqual(['newer']);

      // Now the older response finally lands. It MUST NOT overwrite the
      // newer state — that would be the stale-write bug Codex flagged.
      const olderHits: TaskSearchResult[] = [
        {
          ...makeTask('older', { title: 'Older hit' }),
          score: 1,
          mode: 'keyword',
        },
      ];
      firstReq.flush(olderHits);
      await fixture.whenStable();
      fixture.detectChanges();
      expect(component.visibleTasks().map((t) => t.id)).toEqual(['newer']);
    });

    it('stale-response race: a slow search whose response arrives AFTER a clear is silently dropped — grid stays cleared', async () => {
      await init([makeTask('cached', { title: 'Cached' })]);

      // Fire a slow search that we will clear before its response lands.
      component.onSearch({ q: 'slow', mode: 'semantic' });
      await fixture.whenStable();
      const slowReq = http.match(
        (r) => r.method === 'GET' && r.url === '/tasks/search',
      )[0];

      // User clears the input — searchResults() must revert to null
      // immediately and any in-flight response must be dropped.
      component.onSearch(null);
      await fixture.whenStable();
      fixture.detectChanges();
      expect(component.visibleTasks().map((t) => t.id)).toEqual(['cached']);

      // Slow response finally lands. The grid MUST stay on the cached
      // unsearched list — no resurrection of search results.
      const lateHits: TaskSearchResult[] = [
        {
          ...makeTask('late', { title: 'Late hit' }),
          score: 0.4,
          mode: 'semantic',
        },
      ];
      slowReq.flush(lateHits);
      await fixture.whenStable();
      fixture.detectChanges();
      expect(component.visibleTasks().map((t) => t.id)).toEqual(['cached']);
    });
  });
});
