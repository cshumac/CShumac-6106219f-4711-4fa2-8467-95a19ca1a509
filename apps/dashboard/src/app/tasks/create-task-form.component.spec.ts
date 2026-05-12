import { ComponentFixture, TestBed } from '@angular/core/testing';
import type { CategorizationSuggestion } from '@turbo-vets-init/data';
import { Subject } from 'rxjs';
import {
  CATEGORIZE_DEBOUNCE_MS,
  CreateTaskFormComponent,
} from './create-task-form.component';
import { CategorizeService } from './categorize.service';

class FakeCategorizeService {
  /** One subject per `suggest()` call so tests can resolve them in order. */
  public readonly subjects: Subject<CategorizationSuggestion>[] = [];
  public readonly calls: Array<{ title: string; description?: string }> = [];

  suggest(req: { title: string; description?: string }) {
    this.calls.push(req);
    const subject = new Subject<CategorizationSuggestion>();
    this.subjects.push(subject);
    return subject.asObservable();
  }

  resolveLatest(suggestion: CategorizationSuggestion): void {
    const subject = this.subjects[this.subjects.length - 1];
    if (!subject) throw new Error('No pending suggestion to resolve');
    subject.next(suggestion);
    subject.complete();
  }
}

const ENGINEERING_HIGH: CategorizationSuggestion = {
  category: 'Engineering',
  priority: 'High',
  tags: ['security', 'infra'],
  estimatedEffort: 'S',
};

/**
 * Flush microtask queue. Zoneless Angular + Jest fake timers means we
 * cannot `await fixture.whenStable()` (it hangs because the stability
 * signal threads through the real timer queue). One `Promise.resolve()`
 * await is enough to let `queueMicrotask`-scheduled effects (e.g., the
 * chip's focus/select) settle before the next assertion.
 */
async function flushMicrotasks(): Promise<void> {
  await Promise.resolve();
}

describe('CreateTaskFormComponent', () => {
  let fixture: ComponentFixture<CreateTaskFormComponent>;
  let component: CreateTaskFormComponent;
  let categorize: FakeCategorizeService;

  beforeEach(async () => {
    jest.useFakeTimers();
    categorize = new FakeCategorizeService();
    await TestBed.configureTestingModule({
      imports: [CreateTaskFormComponent],
      providers: [{ provide: CategorizeService, useValue: categorize }],
    }).compileComponents();
    fixture = TestBed.createComponent(CreateTaskFormComponent);
    component = fixture.componentInstance;
    fixture.detectChanges();
  });

  afterEach(() => {
    jest.useRealTimers();
  });

  function el<T extends Element>(sel: string): T {
    const found = (fixture.nativeElement as HTMLElement).querySelector<T>(sel);
    if (!found) throw new Error(`Element not found: ${sel}`);
    return found;
  }

  function elNullable<T extends Element>(sel: string): T | null {
    return (fixture.nativeElement as HTMLElement).querySelector<T>(sel);
  }

  function typeInto(testid: string, value: string): void {
    const input = el<HTMLInputElement | HTMLTextAreaElement>(
      `[data-testid="${testid}"]`,
    );
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }

  describe('static layout (issue 05b chrome stays)', () => {
    it('renders title input, description input, category select, submit, and chip-group region', () => {
      const root = fixture.nativeElement as HTMLElement;
      expect(root.querySelector('[data-testid="new-task-form"]')).toBeTruthy();
      expect(root.querySelector('[data-testid="new-task-title"]')).toBeTruthy();
      expect(
        root.querySelector('[data-testid="new-task-description"]'),
      ).toBeTruthy();
      expect(
        root.querySelector('[data-testid="new-task-category"]'),
      ).toBeTruthy();
      expect(
        root.querySelector('[data-testid="new-task-submit"]'),
      ).toBeTruthy();
      expect(
        root.querySelector('[data-testid="create-task-chip-group"]'),
      ).toBeTruthy();
    });

    it('the chip-group region is empty until the user types and the categorize service responds', () => {
      const slot = el('[data-testid="create-task-chip-group"]');
      expect(slot.children.length).toBe(0);
    });

    it('all interactive controls hit the 44px tap-target minimum', () => {
      const root = fixture.nativeElement as HTMLElement;
      const ctrls = root.querySelectorAll('input, select, button, textarea');
      expect(ctrls.length).toBeGreaterThan(0);
      ctrls.forEach((c) => {
        const cls = (c as HTMLElement).getAttribute('class') ?? '';
        expect(cls).toMatch(/(min-h-\[44px\]|tv-tap-target)/);
      });
    });
  });

  describe('debounced /categorize call', () => {
    it('does NOT fire /categorize before the debounce window elapses', () => {
      typeInto('new-task-title', 'Fix SSL cert');
      jest.advanceTimersByTime(CATEGORIZE_DEBOUNCE_MS - 1);
      expect(categorize.calls).toHaveLength(0);
    });

    it('fires /categorize once {title} settles', () => {
      typeInto('new-task-title', 'Fix SSL cert');
      jest.advanceTimersByTime(CATEGORIZE_DEBOUNCE_MS + 1);
      expect(categorize.calls).toHaveLength(1);
      expect(categorize.calls[0].title).toBe('Fix SSL cert');
    });

    it('passes description when present', () => {
      typeInto('new-task-title', 'Fix SSL cert');
      typeInto('new-task-description', 'staging');
      jest.advanceTimersByTime(CATEGORIZE_DEBOUNCE_MS + 1);
      expect(categorize.calls[categorize.calls.length - 1]).toEqual({
        title: 'Fix SSL cert',
        description: 'staging',
      });
    });

    it('does NOT fire /categorize when title is empty (avoids cost on idle form)', () => {
      typeInto('new-task-title', '');
      typeInto('new-task-description', 'just notes');
      jest.advanceTimersByTime(CATEGORIZE_DEBOUNCE_MS + 1);
      expect(categorize.calls).toHaveLength(0);
    });

    it('coalesces rapid typing into a single suggestion call', () => {
      typeInto('new-task-title', 'F');
      jest.advanceTimersByTime(CATEGORIZE_DEBOUNCE_MS - 50);
      typeInto('new-task-title', 'Fix');
      jest.advanceTimersByTime(CATEGORIZE_DEBOUNCE_MS - 50);
      typeInto('new-task-title', 'Fix SSL cert');
      jest.advanceTimersByTime(CATEGORIZE_DEBOUNCE_MS + 1);
      expect(categorize.calls).toHaveLength(1);
      expect(categorize.calls[0].title).toBe('Fix SSL cert');
    });
  });

  describe('chip rendering after suggestions arrive', () => {
    it('renders five chips (category, priority, 2 tags, effort) for ENGINEERING_HIGH', () => {
      typeInto('new-task-title', 'Fix SSL cert');
      jest.advanceTimersByTime(CATEGORIZE_DEBOUNCE_MS + 1);
      categorize.resolveLatest(ENGINEERING_HIGH);
      fixture.detectChanges();
      const chips = (fixture.nativeElement as HTMLElement).querySelectorAll(
        '[data-testid="chip-button"]',
      );
      // 1 category + 1 priority + 2 tags + 1 effort = 5
      expect(chips.length).toBe(5);
    });

    it('chips reflect the suggested values verbatim', () => {
      typeInto('new-task-title', 'Fix SSL cert');
      jest.advanceTimersByTime(CATEGORIZE_DEBOUNCE_MS + 1);
      categorize.resolveLatest(ENGINEERING_HIGH);
      fixture.detectChanges();
      const text =
        (fixture.nativeElement as HTMLElement).textContent ?? '';
      expect(text).toContain('Engineering');
      expect(text).toContain('High');
      expect(text).toContain('security');
      expect(text).toContain('infra');
      expect(text).toContain('S');
    });
  });

  describe('submit emits user-overridden values', () => {
    it('without categorization: emits {title, category} (back-compat)', () => {
      const emit = jest.fn();
      component.create.subscribe(emit);
      typeInto('new-task-title', 'Write report');
      const sel = el<HTMLSelectElement>('[data-testid="new-task-category"]');
      sel.value = 'Personal';
      sel.dispatchEvent(new Event('change'));
      fixture.detectChanges();

      el<HTMLFormElement>('[data-testid="new-task-form"]').dispatchEvent(
        new Event('submit', { bubbles: true, cancelable: true }),
      );
      expect(emit).toHaveBeenCalledWith({
        title: 'Write report',
        category: 'Personal',
      });
    });

    it('with categorization: emits all suggested fields including chips', () => {
      const emit = jest.fn();
      component.create.subscribe(emit);
      typeInto('new-task-title', 'Fix SSL cert');
      typeInto('new-task-description', 'staging');
      jest.advanceTimersByTime(CATEGORIZE_DEBOUNCE_MS + 1);
      categorize.resolveLatest(ENGINEERING_HIGH);
      fixture.detectChanges();

      el<HTMLFormElement>('[data-testid="new-task-form"]').dispatchEvent(
        new Event('submit', { bubbles: true, cancelable: true }),
      );
      expect(emit).toHaveBeenCalledTimes(1);
      const payload = emit.mock.calls[0][0];
      expect(payload.title).toBe('Fix SSL cert');
      expect(payload.description).toBe('staging');
      expect(payload.suggestedCategory).toBe('Engineering');
      expect(payload.priority).toBe('High');
      expect(payload.tags).toEqual(['security', 'infra']);
      expect(payload.estimatedEffort).toBe('S');
    });

    it('user override on a chip flows into the submitted payload (AC: user override is what gets POSTed)', async () => {
      const emit = jest.fn();
      component.create.subscribe(emit);
      typeInto('new-task-title', 'Fix SSL cert');
      jest.advanceTimersByTime(CATEGORIZE_DEBOUNCE_MS + 1);
      categorize.resolveLatest(ENGINEERING_HIGH);
      fixture.detectChanges();

      const chips = (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLButtonElement>(
        '[data-testid="chip-button"]',
      );
      const priorityChip = Array.from(chips).find((c) =>
        (c.textContent ?? '').toLowerCase().includes('priority'),
      );
      if (!priorityChip) throw new Error('priority chip button not found');
      priorityChip.click();
      // queueMicrotask inside the chip schedules focus/select; flush.
      await flushMicrotasks();
      fixture.detectChanges();
      const inputs = (fixture.nativeElement as HTMLElement).querySelectorAll<HTMLInputElement>(
        '[data-testid="chip-input"]',
      );
      const priorityInput = Array.from(inputs).find(
        (i) => i.value === 'High',
      );
      if (!priorityInput) throw new Error('priority chip input not found');
      priorityInput.value = 'Medium';
      priorityInput.dispatchEvent(new Event('input'));
      priorityInput.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Enter' }),
      );
      fixture.detectChanges();

      el<HTMLFormElement>('[data-testid="new-task-form"]').dispatchEvent(
        new Event('submit', { bubbles: true, cancelable: true }),
      );
      const payload = emit.mock.calls[0][0];
      expect(payload.priority).toBe('Medium');
    });
  });

  it('does not emit when the title is empty (form invalid)', () => {
    const emit = jest.fn();
    component.create.subscribe(emit);
    el<HTMLFormElement>('[data-testid="new-task-form"]').dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true }),
    );
    expect(emit).not.toHaveBeenCalled();
  });

  it('clears the title field after a successful submit (and resets chip state)', () => {
    typeInto('new-task-title', 'something');
    jest.advanceTimersByTime(CATEGORIZE_DEBOUNCE_MS + 1);
    categorize.resolveLatest(ENGINEERING_HIGH);
    fixture.detectChanges();

    el<HTMLFormElement>('[data-testid="new-task-form"]').dispatchEvent(
      new Event('submit', { bubbles: true, cancelable: true }),
    );
    fixture.detectChanges();

    const title = el<HTMLInputElement>('[data-testid="new-task-title"]');
    expect(title.value).toBe('');
    expect(elNullable('[data-testid="chip-button"]')).toBeFalsy();
  });
});
