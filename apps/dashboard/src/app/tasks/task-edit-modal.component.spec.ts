import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { Task } from '@turbo-vets-init/data';
import {
  TaskEditModalComponent,
  type TaskEditPayload,
} from './task-edit-modal.component';

function makeTask(overrides: Partial<Task> = {}): Task {
  return {
    id: 't-1',
    title: 'Original title',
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

describe('TaskEditModalComponent', () => {
  let fixture: ComponentFixture<TaskEditModalComponent>;
  let component: TaskEditModalComponent;

  async function mount(task: Task): Promise<void> {
    fixture = TestBed.createComponent(TaskEditModalComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('task', task);
    // First detectChanges() runs ngOnInit (which hydrates the `*Draft`
    // class fields) and binds `[(ngModel)]` to those fields. ngModel
    // propagates the model value into the DOM on a microtask, so a
    // second tick after `whenStable()` is needed before the inputs
    // actually reflect the hydrated values.
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [TaskEditModalComponent],
    }).compileComponents();
  });

  function el<T extends Element>(sel: string): T {
    const found = (fixture.nativeElement as HTMLElement).querySelector<T>(sel);
    if (!found) throw new Error(`Element not found: ${sel}`);
    return found;
  }

  it('hydrates form fields from the input task', async () => {
    await mount(
      makeTask({
        title: 'Buy milk',
        description: 'Whole milk',
        category: 'Personal',
        priority: 'high',
        tags: ['errand', 'home'],
        estimatedEffort: 2,
        status: 'in_progress',
      }),
    );
    expect(el<HTMLInputElement>('[data-testid="task-edit-title"]').value).toBe(
      'Buy milk',
    );
    expect(
      el<HTMLTextAreaElement>('[data-testid="task-edit-description"]').value,
    ).toBe('Whole milk');
    expect(
      el<HTMLInputElement>('[data-testid="task-edit-category"]').value,
    ).toBe('Personal');
    expect(el<HTMLInputElement>('[data-testid="task-edit-tags"]').value).toBe(
      'errand, home',
    );
  });

  it('emits a diff-only payload on submit (untouched fields are absent)', async () => {
    await mount(makeTask({ title: 'A', category: 'Work', priority: 'medium' }));
    const titleInput = el<HTMLInputElement>('[data-testid="task-edit-title"]');
    titleInput.value = 'B';
    titleInput.dispatchEvent(new Event('input'));
    await fixture.whenStable();

    const spy = jest.fn<void, [TaskEditPayload]>();
    component.save.subscribe(spy);
    el<HTMLFormElement>('[data-testid="task-edit-form"]').dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true }),
    );
    expect(spy).toHaveBeenCalledTimes(1);
    expect(spy.mock.calls[0][0]).toEqual({ title: 'B' });
  });

  it('emits null for a cleared description / category / priority (explicit clear, not no-op)', async () => {
    await mount(
      makeTask({
        description: 'something',
        category: 'Work',
        priority: 'high',
      }),
    );
    const descInput = el<HTMLTextAreaElement>(
      '[data-testid="task-edit-description"]',
    );
    descInput.value = '';
    descInput.dispatchEvent(new Event('input'));
    const catInput = el<HTMLInputElement>('[data-testid="task-edit-category"]');
    catInput.value = '';
    catInput.dispatchEvent(new Event('input'));
    const priSelect = el<HTMLSelectElement>(
      '[data-testid="task-edit-priority"]',
    );
    priSelect.value = '';
    priSelect.dispatchEvent(new Event('change'));
    await fixture.whenStable();

    const spy = jest.fn<void, [TaskEditPayload]>();
    component.save.subscribe(spy);
    el<HTMLFormElement>('[data-testid="task-edit-form"]').dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true }),
    );
    expect(spy.mock.calls[0][0]).toEqual({
      description: null,
      category: null,
      priority: null,
    });
  });

  it('parses comma-separated tags into a string[] and skips emit when unchanged', async () => {
    await mount(makeTask({ tags: ['a', 'b'] }));
    const tagsInput = el<HTMLInputElement>('[data-testid="task-edit-tags"]');
    tagsInput.value = 'a, b, c';
    tagsInput.dispatchEvent(new Event('input'));
    await fixture.whenStable();

    const spy = jest.fn<void, [TaskEditPayload]>();
    component.save.subscribe(spy);
    el<HTMLFormElement>('[data-testid="task-edit-form"]').dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true }),
    );
    expect(spy.mock.calls[0][0]).toEqual({ tags: ['a', 'b', 'c'] });
  });

  it('a no-op submit (no fields changed) fires cancel rather than save — avoids a pointless PUT', async () => {
    await mount(makeTask());
    const saveSpy = jest.fn();
    const cancelSpy = jest.fn();
    component.save.subscribe(saveSpy);
    component.dismiss.subscribe(cancelSpy);
    el<HTMLFormElement>('[data-testid="task-edit-form"]').dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true }),
    );
    expect(saveSpy).not.toHaveBeenCalled();
    expect(cancelSpy).toHaveBeenCalledTimes(1);
  });

  it('an empty title is rejected with an inline error, no save emitted', async () => {
    await mount(makeTask({ title: 'something' }));
    const titleInput = el<HTMLInputElement>('[data-testid="task-edit-title"]');
    titleInput.value = '   ';
    titleInput.dispatchEvent(new Event('input'));
    await fixture.whenStable();

    const saveSpy = jest.fn();
    component.save.subscribe(saveSpy);
    el<HTMLFormElement>('[data-testid="task-edit-form"]').dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true }),
    );
    fixture.detectChanges();
    expect(saveSpy).not.toHaveBeenCalled();
    expect(
      (fixture.nativeElement as HTMLElement).querySelector(
        '[data-testid="task-edit-error"]',
      ),
    ).toBeTruthy();
  });

  it('Escape key emits cancel', async () => {
    await mount(makeTask());
    const spy = jest.fn();
    component.dismiss.subscribe(spy);
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }));
    expect(spy).toHaveBeenCalled();
  });

  it('shows a server error message and disables submit while saving', async () => {
    await mount(makeTask());
    fixture.componentRef.setInput('submitting', true);
    fixture.componentRef.setInput('errorMessage', 'Could not save changes.');
    fixture.detectChanges();

    expect(el<HTMLButtonElement>('[data-testid="task-edit-save"]').disabled).toBe(
      true,
    );
    expect(el<HTMLElement>('[data-testid="task-edit-error"]').textContent).toContain(
      'Could not save changes.',
    );
  });

  it('does not emit save or dismiss while submitting', async () => {
    await mount(makeTask({ title: 'A' }));
    fixture.componentRef.setInput('submitting', true);
    fixture.detectChanges();
    const saveSpy = jest.fn();
    const dismissSpy = jest.fn();
    component.save.subscribe(saveSpy);
    component.dismiss.subscribe(dismissSpy);

    const titleInput = el<HTMLInputElement>('[data-testid="task-edit-title"]');
    titleInput.value = 'B';
    titleInput.dispatchEvent(new Event('input'));
    await fixture.whenStable();
    el<HTMLFormElement>('[data-testid="task-edit-form"]').dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true }),
    );
    el<HTMLButtonElement>('[data-testid="task-edit-cancel"]').click();

    expect(saveSpy).not.toHaveBeenCalled();
    expect(dismissSpy).not.toHaveBeenCalled();
  });
});
