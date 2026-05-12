import { ComponentFixture, TestBed } from '@angular/core/testing';
import {
  TaskConfirmationCardComponent,
  type ChatTaskMutationConfirmation,
} from './task-confirmation-card.component';

describe('TaskConfirmationCardComponent', () => {
  let fixture: ComponentFixture<TaskConfirmationCardComponent>;
  let component: TaskConfirmationCardComponent;

  async function mount(
    confirmation: ChatTaskMutationConfirmation,
  ): Promise<void> {
    await TestBed.configureTestingModule({
      imports: [TaskConfirmationCardComponent],
    }).compileComponents();
    fixture = TestBed.createComponent(TaskConfirmationCardComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('confirmation', confirmation);
    fixture.detectChanges();
    await fixture.whenStable();
  }

  function el<T extends Element>(selector: string): T {
    const found = (fixture.nativeElement as HTMLElement).querySelector<T>(
      selector,
    );
    if (!found) throw new Error(`Element not found: ${selector}`);
    return found;
  }

  it('renders update fields and emits confirm only from the confirm button', async () => {
    const pending: ChatTaskMutationConfirmation = {
      kind: 'update',
      draft: {
        taskId: 't-1',
        title: 'Patch cert',
        changes: { priority: 'high', category: 'Security' },
      },
    };
    await mount(pending);
    const spy = jest.fn();
    component.confirm.subscribe(spy);

    expect(el<HTMLElement>('[data-testid="chat-confirmation-title"]').textContent).toContain(
      'Patch cert',
    );
    expect(
      (fixture.nativeElement as HTMLElement).querySelectorAll(
        '[data-testid="chat-confirmation-field"]',
      ),
    ).toHaveLength(2);
    expect(spy).not.toHaveBeenCalled();

    el<HTMLButtonElement>('[data-testid="chat-confirmation-confirm"]').click();
    expect(spy).toHaveBeenCalledWith(pending);
  });

  it('renders delete confirmation and cancel is a no-op for mutation', async () => {
    const pending: ChatTaskMutationConfirmation = {
      kind: 'delete',
      draft: {
        taskId: 't-2',
        title: 'Obsolete task',
        reason: 'Duplicate task.',
      },
    };
    await mount(pending);
    const confirmSpy = jest.fn();
    const cancelSpy = jest.fn();
    component.confirm.subscribe(confirmSpy);
    component.cancelled.subscribe(cancelSpy);

    expect(el<HTMLElement>('[data-testid="chat-confirmation-reason"]').textContent).toContain(
      'Duplicate task.',
    );
    el<HTMLButtonElement>('[data-testid="chat-confirmation-cancel"]').click();

    expect(cancelSpy).toHaveBeenCalledTimes(1);
    expect(confirmSpy).not.toHaveBeenCalled();
  });

  it('disables actions while submitting and renders errors', async () => {
    await mount({
      kind: 'delete',
      draft: { taskId: 't-2', title: 'Obsolete task' },
    });
    fixture.componentRef.setInput('submitting', true);
    fixture.componentRef.setInput('errorMessage', 'Could not delete task.');
    fixture.detectChanges();
    const confirmSpy = jest.fn();
    const cancelSpy = jest.fn();
    component.confirm.subscribe(confirmSpy);
    component.cancelled.subscribe(cancelSpy);

    el<HTMLButtonElement>('[data-testid="chat-confirmation-confirm"]').click();
    el<HTMLButtonElement>('[data-testid="chat-confirmation-cancel"]').click();

    expect(confirmSpy).not.toHaveBeenCalled();
    expect(cancelSpy).not.toHaveBeenCalled();
    expect(
      el<HTMLElement>('[data-testid="chat-confirmation-error"]').textContent,
    ).toContain('Could not delete task.');
  });
});
