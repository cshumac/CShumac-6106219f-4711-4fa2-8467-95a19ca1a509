import { ComponentFixture, TestBed } from '@angular/core/testing';
import {
  ActivatedRoute,
  convertToParamMap,
  provideRouter,
  Router,
} from '@angular/router';
import type { AuthenticatedUser, Task } from '@turbo-vets-init/data';
import { BehaviorSubject, Subject, of, throwError } from 'rxjs';
import { AuthService } from '../auth/auth.service';
import { TaskDetailPageComponent } from './task-detail-page.component';
import { TaskService } from './task.service';

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 't-1',
    title: 'Original task',
    description: 'A task description',
    category: 'Engineering',
    priority: 'high',
    tags: ['security', 'ops'],
    estimatedEffort: 3,
    status: 'todo',
    assigneeId: 'user-2',
    orgId: 'org-a',
    createdById: 'user-1',
    createdAt: new Date('2026-01-01T00:00:00Z'),
    updatedAt: new Date('2026-01-02T00:00:00Z'),
    ...overrides,
  };
}

function claims(role: AuthenticatedUser['role']): AuthenticatedUser {
  return {
    userId: 'user-1',
    email: 'user@example.com',
    orgId: 'org-a',
    role,
  };
}

describe('TaskDetailPageComponent', () => {
  let fixture: ComponentFixture<TaskDetailPageComponent>;
  let taskService: {
    get: jest.Mock;
    update: jest.Mock;
    remove: jest.Mock;
  };
  let router: Router;
  let paramMap$: BehaviorSubject<ReturnType<typeof convertToParamMap>>;

  async function setup(
    task: Task | null = makeTask(),
    role: AuthenticatedUser['role'] = 'Owner',
  ): Promise<void> {
    paramMap$ = new BehaviorSubject(convertToParamMap({ id: 't-1' }));
    taskService = {
      get: jest
        .fn()
        .mockReturnValue(task ? of(task) : throwError(() => new Error('404'))),
      update: jest.fn(),
      remove: jest.fn(),
    };
    await TestBed.configureTestingModule({
      imports: [TaskDetailPageComponent],
      providers: [
        provideRouter([{ path: 'tasks', children: [] }]),
        { provide: TaskService, useValue: taskService },
        { provide: AuthService, useValue: { getClaims: () => claims(role) } },
        { provide: ActivatedRoute, useValue: { paramMap: paramMap$ } },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(TaskDetailPageComponent);
    router = TestBed.inject(Router);
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function el<T extends Element>(selector: string): T {
    const found = (fixture.nativeElement as HTMLElement).querySelector<T>(
      selector,
    );
    if (!found) throw new Error(`Element not found: ${selector}`);
    return found;
  }

  it('loads by route id and renders the full task detail fields', async () => {
    await setup(makeTask());

    expect(taskService.get).toHaveBeenCalledWith('t-1');
    expect(el<HTMLElement>('[data-testid="task-detail-title"]').textContent).toContain(
      'Original task',
    );
    expect(el<HTMLElement>('[data-testid="task-detail-status"]').textContent).toContain(
      'todo',
    );
    expect(
      el<HTMLElement>('[data-testid="task-detail-priority"]').textContent,
    ).toContain('high');
    expect(
      el<HTMLElement>('[data-testid="task-detail-category"]').textContent,
    ).toContain('Engineering');
    expect(
      el<HTMLElement>('[data-testid="task-detail-assignee"]').textContent,
    ).toContain('user-2');
    expect(el<HTMLElement>('[data-testid="task-detail-org"]').textContent).toContain(
      'org-a',
    );
    expect(
      (fixture.nativeElement as HTMLElement).querySelectorAll(
        '[data-testid="task-detail-tag"]',
      ),
    ).toHaveLength(2);
  });

  it('shows edit/delete actions for Owner or Admin', async () => {
    await setup(makeTask(), 'Admin');
    expect(
      (fixture.nativeElement as HTMLElement).querySelector(
        '[data-testid="task-detail-edit"]',
      ),
    ).toBeTruthy();
    expect(
      (fixture.nativeElement as HTMLElement).querySelector(
        '[data-testid="task-detail-delete"]',
      ),
    ).toBeTruthy();
  });

  it('keeps Viewer read-only', async () => {
    await setup(makeTask(), 'Viewer');
    expect(
      (fixture.nativeElement as HTMLElement).querySelector(
        '[data-testid="task-detail-edit"]',
      ),
    ).toBeNull();
    expect(
      (fixture.nativeElement as HTMLElement).querySelector(
        '[data-testid="task-detail-readonly"]',
      ),
    ).toBeTruthy();
  });

  it('saves edits through TaskService.update only after modal submit', async () => {
    const update$ = new Subject<Task>();
    await setup(makeTask(), 'Owner');
    taskService.update.mockReturnValue(update$.asObservable());

    el<HTMLButtonElement>('[data-testid="task-detail-edit"]').click();
    fixture.detectChanges();
    await fixture.whenStable();

    const titleInput = el<HTMLInputElement>('[data-testid="task-edit-title"]');
    titleInput.value = 'Updated title';
    titleInput.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    expect(taskService.update).not.toHaveBeenCalled();

    el<HTMLFormElement>('[data-testid="task-edit-form"]').dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true }),
    );
    expect(taskService.update).toHaveBeenCalledWith('t-1', {
      title: 'Updated title',
    });

    update$.next(makeTask({ title: 'Updated title' }));
    update$.complete();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(el<HTMLElement>('[data-testid="task-detail-title"]').textContent).toContain(
      'Updated title',
    );
  });

  it('delete cancel is a no-op and confirm calls remove before navigating back', async () => {
    const remove$ = new Subject<void>();
    await setup(makeTask(), 'Owner');
    taskService.remove.mockReturnValue(remove$.asObservable());
    const navSpy = jest.spyOn(router, 'navigate').mockResolvedValue(true);

    el<HTMLButtonElement>('[data-testid="task-detail-delete"]').click();
    fixture.detectChanges();
    await fixture.whenStable();
    el<HTMLButtonElement>('[data-testid="task-delete-cancel"]').click();
    fixture.detectChanges();
    expect(taskService.remove).not.toHaveBeenCalled();

    el<HTMLButtonElement>('[data-testid="task-detail-delete"]').click();
    fixture.detectChanges();
    await fixture.whenStable();
    el<HTMLButtonElement>('[data-testid="task-delete-confirm"]').click();
    expect(taskService.remove).toHaveBeenCalledWith('t-1');

    remove$.next();
    remove$.complete();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(navSpy).toHaveBeenCalledWith(['/tasks']);
  });

  it('shows a load error when the route id is not in the scoped task list', async () => {
    await setup(null, 'Owner');
    expect(el<HTMLElement>('[data-testid="task-detail-error"]').textContent).toContain(
      'Task not found.',
    );
  });

  it('keeps the edit modal open with an inline error when update fails', async () => {
    await setup(makeTask(), 'Owner');
    taskService.update.mockReturnValue(throwError(() => new Error('boom')));

    el<HTMLButtonElement>('[data-testid="task-detail-edit"]').click();
    fixture.detectChanges();
    await fixture.whenStable();
    const titleInput = el<HTMLInputElement>('[data-testid="task-edit-title"]');
    titleInput.value = 'Updated title';
    titleInput.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    el<HTMLFormElement>('[data-testid="task-edit-form"]').dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true }),
    );
    fixture.detectChanges();
    await fixture.whenStable();

    expect(
      (fixture.nativeElement as HTMLElement).querySelector(
        '[data-testid="task-edit-modal"]',
      ),
    ).toBeTruthy();
    expect(el<HTMLElement>('[data-testid="task-edit-error"]').textContent).toContain(
      'Could not save changes.',
    );
  });
});
