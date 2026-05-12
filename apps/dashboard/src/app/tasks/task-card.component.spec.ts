import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { Task } from '@turbo-vets-init/data';
import { TaskCardComponent } from './task-card.component';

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

describe('TaskCardComponent', () => {
  let fixture: ComponentFixture<TaskCardComponent>;
  let component: TaskCardComponent;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TaskCardComponent],
      providers: [provideRouter([{ path: 'tasks/:id', children: [] }])],
    }).compileComponents();
    fixture = TestBed.createComponent(TaskCardComponent);
    component = fixture.componentInstance;
  });

  function setTask(t: Task): void {
    fixture.componentRef.setInput('task', t);
    fixture.detectChanges();
  }

  function el<T extends Element>(sel: string): T {
    const found = (fixture.nativeElement as HTMLElement).querySelector<T>(sel);
    if (!found) throw new Error(`Element not found: ${sel}`);
    return found;
  }

  it('renders the task title and category chip', () => {
    setTask(makeTask('1', { title: 'Buy milk', category: 'Personal' }));
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('[data-testid="task-card"]')?.textContent).toContain('Buy milk');
    expect(root.textContent).toContain('Personal');
  });

  it('exposes a status chip class for the current status (tv-status-todo etc.)', () => {
    setTask(makeTask('1', { status: 'in_progress' }));
    const chip = el<HTMLElement>('[data-testid^="task-status-"]');
    const cls = chip.getAttribute('class') ?? '';
    expect(cls).toMatch(/tv-status-in_progress/);
    expect(cls).toMatch(/tv-status-chip/);
  });

  it('emits cycleStatus when the next-status button is clicked', () => {
    const task = makeTask('a');
    setTask(task);
    const spy = jest.fn();
    component.cycleStatus.subscribe(spy);
    el<HTMLButtonElement>('[data-testid="cycle-status-a"]').click();
    expect(spy).toHaveBeenCalledWith(task);
  });

  it('emits delete when the delete button is clicked', () => {
    const task = makeTask('b');
    setTask(task);
    const spy = jest.fn();
    component.delete.subscribe(spy);
    el<HTMLButtonElement>('[data-testid="delete-task-b"]').click();
    expect(spy).toHaveBeenCalledWith(task);
  });

  it('emits edit with the full task when the edit button is clicked (REQ-FS-FE-002)', () => {
    const task = makeTask('e', { title: 'Editable task' });
    setTask(task);
    const spy = jest.fn();
    component.edit.subscribe(spy);
    el<HTMLButtonElement>('[data-testid="edit-task-e"]').click();
    expect(spy).toHaveBeenCalledWith(task);
  });

  it('hides mutation controls and disables drag affordance when canMutate=false', () => {
    fixture.componentRef.setInput('task', makeTask('readonly'));
    fixture.componentRef.setInput('canMutate', false);
    fixture.detectChanges();
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('[data-testid="view-task-readonly"]')).toBeTruthy();
    expect(root.querySelector('[data-testid="cycle-status-readonly"]')).toBeNull();
    expect(root.querySelector('[data-testid="edit-task-readonly"]')).toBeNull();
    expect(root.querySelector('[data-testid="delete-task-readonly"]')).toBeNull();
    expect(el<HTMLElement>('[data-testid="task-card"]').getAttribute('aria-disabled')).toBe(
      'true',
    );
  });

  it('links to the real task detail route', () => {
    setTask(makeTask('detail-id'));
    const link = el<HTMLAnchorElement>('[data-testid="view-task-detail-id"]');
    expect(link.getAttribute('href')).toContain('/tasks/detail-id');
  });

  it('renders an empty score-badge slot when no score input is provided', () => {
    setTask(makeTask('s'));
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('[data-testid="task-score-slot"]')).toBeTruthy();
    expect(root.querySelector('[data-testid="task-score-badge"]')).toBeNull();
  });

  it('renders the score badge with two-decimal formatting when score is set (issue 09)', () => {
    fixture.componentRef.setInput('task', makeTask('s'));
    fixture.componentRef.setInput('score', 0.873);
    fixture.detectChanges();
    const badge = (fixture.nativeElement as HTMLElement).querySelector(
      '[data-testid="task-score-badge"]',
    );
    expect(badge).toBeTruthy();
    expect(badge?.textContent).toContain('0.87');
  });

  it('hides the score badge when score is explicitly null', () => {
    fixture.componentRef.setInput('task', makeTask('s'));
    fixture.componentRef.setInput('score', null);
    fixture.detectChanges();
    expect(
      (fixture.nativeElement as HTMLElement).querySelector(
        '[data-testid="task-score-badge"]',
      ),
    ).toBeNull();
  });

  it('uses the tv-card surface class so tokenized styles apply', () => {
    setTask(makeTask('1'));
    const card = el<HTMLElement>('[data-testid="task-card"]');
    expect(card.getAttribute('class') ?? '').toMatch(/tv-card/);
  });

  it('all interactive controls hit the 44px tap-target minimum', () => {
    setTask(makeTask('a'));
    const buttons = (fixture.nativeElement as HTMLElement).querySelectorAll('button');
    expect(buttons.length).toBeGreaterThan(0);
    buttons.forEach((b) => {
      const cls = (b as HTMLElement).getAttribute('class') ?? '';
      expect(cls).toMatch(/(min-h-\[44px\]|tv-tap-target)/);
    });
  });
});
