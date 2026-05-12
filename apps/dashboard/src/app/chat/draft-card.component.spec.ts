import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import type { ChatTaskDraft } from '@turbo-vets-init/data';
import { DraftCardComponent } from './draft-card.component';

describe('DraftCardComponent (issue 14 — chat-create draft preview + Confirm/Cancel)', () => {
  let fixture: ComponentFixture<DraftCardComponent>;

  function makeFixture(draft: ChatTaskDraft): ComponentFixture<DraftCardComponent> {
    const f = TestBed.createComponent(DraftCardComponent);
    f.componentRef.setInput('draft', draft);
    f.detectChanges();
    return f;
  }

  beforeEach(() => {
    TestBed.configureTestingModule({ imports: [DraftCardComponent] });
    fixture = makeFixture({
      title: 'Fix the SSL cert',
      description: 'Renewed cert is not picking up on staging',
      category: 'Engineering',
      priority: 'high',
      tags: ['security', 'infra'],
      estimatedEffort: 2,
    });
  });

  it('renders the draft title prominently', () => {
    const title = fixture.debugElement.query(
      By.css('[data-testid="chat-draft-title"]'),
    );
    expect(title?.nativeElement.textContent).toContain('Fix the SSL cert');
  });

  it('renders the draft description when present', () => {
    const desc = fixture.debugElement.query(
      By.css('[data-testid="chat-draft-description"]'),
    );
    expect(desc?.nativeElement.textContent).toContain(
      'Renewed cert is not picking up on staging',
    );
  });

  it('hides the description block when description is null', () => {
    const f = makeFixture({ title: 'X', description: null });
    const desc = f.debugElement.query(
      By.css('[data-testid="chat-draft-description"]'),
    );
    expect(desc).toBeNull();
  });

  it('renders category, priority, and effort chips when present', () => {
    expect(
      fixture.debugElement.query(By.css('[data-testid="chat-draft-category"]'))
        ?.nativeElement.textContent,
    ).toContain('Engineering');
    expect(
      fixture.debugElement.query(By.css('[data-testid="chat-draft-priority"]'))
        ?.nativeElement.textContent.toLowerCase(),
    ).toContain('high');
    expect(
      fixture.debugElement.query(By.css('[data-testid="chat-draft-effort"]'))
        ?.nativeElement.textContent,
    ).toContain('2');
  });

  it('renders one chip per tag', () => {
    const tags = fixture.debugElement.queryAll(
      By.css('[data-testid="chat-draft-tag"]'),
    );
    expect(tags.length).toBe(2);
    expect(tags[0].nativeElement.textContent).toContain('security');
    expect(tags[1].nativeElement.textContent).toContain('infra');
  });

  it('emits (confirm) with the unchanged draft when the Confirm button is clicked', () => {
    const emit = jest.fn();
    fixture.componentInstance.confirm.subscribe(emit);
    const btn = fixture.debugElement.query(
      By.css('[data-testid="chat-draft-confirm"]'),
    );
    btn.triggerEventHandler('click', null);
    expect(emit).toHaveBeenCalledTimes(1);
    expect(emit.mock.calls[0][0]).toMatchObject({
      title: 'Fix the SSL cert',
      priority: 'high',
    });
  });

  it('emits (cancelled) when the Cancel button is clicked', () => {
    const emit = jest.fn();
    fixture.componentInstance.cancelled.subscribe(emit);
    const btn = fixture.debugElement.query(
      By.css('[data-testid="chat-draft-cancel"]'),
    );
    btn.triggerEventHandler('click', null);
    expect(emit).toHaveBeenCalledTimes(1);
  });

  it('disables the Confirm button while submitting=true (caller sets this during the inflight POST)', () => {
    fixture.componentRef.setInput('submitting', true);
    fixture.detectChanges();
    const btn = fixture.debugElement.query(
      By.css('[data-testid="chat-draft-confirm"]'),
    );
    expect(btn.nativeElement.disabled).toBe(true);
  });

  it('shows an error message when error is set (e.g., 502 llm_invalid_response)', () => {
    fixture.componentRef.setInput('errorMessage', 'Something went wrong.');
    fixture.detectChanges();
    const err = fixture.debugElement.query(
      By.css('[data-testid="chat-draft-error"]'),
    );
    expect(err?.nativeElement.textContent).toContain('Something went wrong.');
  });
});
