import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { Task } from '@turbo-vets-init/data';
import { TaskDeleteConfirmModalComponent } from './task-delete-confirm-modal.component';

function makeTask(): Task {
  return {
    id: 't-1',
    title: 'Delete me',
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
  };
}

describe('TaskDeleteConfirmModalComponent', () => {
  let fixture: ComponentFixture<TaskDeleteConfirmModalComponent>;
  let component: TaskDeleteConfirmModalComponent;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TaskDeleteConfirmModalComponent],
    }).compileComponents();
    fixture = TestBed.createComponent(TaskDeleteConfirmModalComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('task', makeTask());
    fixture.detectChanges();
  });

  function el<T extends Element>(sel: string): T {
    const found = (fixture.nativeElement as HTMLElement).querySelector<T>(sel);
    if (!found) throw new Error(`Element not found: ${sel}`);
    return found;
  }

  it('renders the task title in the destructive confirmation copy', () => {
    expect(el<HTMLElement>('[data-testid="task-delete-modal"]').textContent).toContain(
      'Delete me',
    );
  });

  it('Confirm emits the task, while Cancel emits dismiss only', () => {
    const confirmSpy = jest.fn();
    const dismissSpy = jest.fn();
    component.confirm.subscribe(confirmSpy);
    component.dismiss.subscribe(dismissSpy);

    el<HTMLButtonElement>('[data-testid="task-delete-cancel"]').click();
    expect(dismissSpy).toHaveBeenCalledTimes(1);
    expect(confirmSpy).not.toHaveBeenCalled();

    el<HTMLButtonElement>('[data-testid="task-delete-confirm"]').click();
    expect(confirmSpy).toHaveBeenCalledWith(makeTask());
  });

  it('does not emit while submitting', () => {
    fixture.componentRef.setInput('submitting', true);
    fixture.detectChanges();
    const confirmSpy = jest.fn();
    const dismissSpy = jest.fn();
    component.confirm.subscribe(confirmSpy);
    component.dismiss.subscribe(dismissSpy);

    el<HTMLButtonElement>('[data-testid="task-delete-confirm"]').click();
    el<HTMLButtonElement>('[data-testid="task-delete-cancel"]').click();

    expect(confirmSpy).not.toHaveBeenCalled();
    expect(dismissSpy).not.toHaveBeenCalled();
  });

  it('shows a retryable error message when provided', () => {
    fixture.componentRef.setInput('errorMessage', 'Could not delete task.');
    fixture.detectChanges();
    expect(el<HTMLElement>('[data-testid="task-delete-error"]').textContent).toContain(
      'Could not delete task.',
    );
  });
});
