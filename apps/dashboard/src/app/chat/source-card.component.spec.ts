import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';
import type { TaskRef } from '@turbo-vets-init/data';
import { SourceCardComponent } from './source-card.component';

describe('SourceCardComponent (issue 08)', () => {
  let fixture: ComponentFixture<SourceCardComponent>;
  let router: Router;

  const SOURCE: TaskRef = {
    taskId: 't-42',
    title: 'Citation title',
    snippet: 'Snippet body for the citation',
  };

  async function setup(source: TaskRef = SOURCE): Promise<void> {
    await TestBed.configureTestingModule({
      imports: [SourceCardComponent],
      providers: [provideRouter([{ path: 'tasks/:id', children: [] }])],
    }).compileComponents();
    fixture = TestBed.createComponent(SourceCardComponent);
    fixture.componentRef.setInput('source', source);
    router = TestBed.inject(Router);
    fixture.detectChanges();
    await fixture.whenStable();
  }

  function el<T extends Element>(selector: string): T | null {
    return (fixture.nativeElement as HTMLElement).querySelector<T>(selector);
  }

  it('renders the title and snippet', async () => {
    await setup();
    const root = el<HTMLElement>('[data-testid="source-card"]');
    expect(root?.textContent).toContain('Citation title');
    expect(root?.textContent).toContain('Snippet body for the citation');
  });

  it('renders a compact similarity score when present', async () => {
    await setup({ ...SOURCE, similarity: 0.9234 });
    const root = el<HTMLElement>('[data-testid="source-card"]');
    expect(root?.textContent).toContain('92%');
  });

  it('exposes the taskId via data-task-id so e2e selectors are stable', async () => {
    await setup();
    const root = el<HTMLElement>('[data-testid="source-card"]');
    expect(root?.getAttribute('data-task-id')).toBe('t-42');
  });

  it('clicking the card navigates to /tasks/:taskId (REQ-AI-FE-004)', async () => {
    await setup();
    const navSpy = jest.spyOn(router, 'navigate').mockResolvedValue(true);
    const root = el<HTMLElement>('[data-testid="source-card"]');
    root?.click();
    await fixture.whenStable();
    expect(navSpy).toHaveBeenCalledWith(['/tasks', 't-42']);
  });

  it('renders a similarity score when source data includes one', async () => {
    await setup({ ...SOURCE, score: 0.812 } as TaskRef & { score: number });
    const score = el<HTMLElement>('[data-testid="source-score"]');
    expect(score?.textContent).toContain('0.81');
  });

  it('does not invent a similarity score when source data has none', async () => {
    await setup(SOURCE);
    expect(
      (fixture.nativeElement as HTMLElement).querySelector(
        '[data-testid="source-score"]',
      ),
    ).toBeNull();
  });

  it('the card is keyboard-activatable (Enter key navigates)', async () => {
    await setup();
    const navSpy = jest.spyOn(router, 'navigate').mockResolvedValue(true);
    const root = el<HTMLElement>('[data-testid="source-card"]');
    expect(root?.getAttribute('role')).toBe('button');
    expect(root?.getAttribute('tabindex')).toBe('0');
    root?.dispatchEvent(
      new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    );
    await fixture.whenStable();
    expect(navSpy).toHaveBeenCalledWith(['/tasks', 't-42']);
  });

  it('hits the 44px tap-target minimum', async () => {
    await setup();
    const root = el<HTMLElement>('[data-testid="source-card"]');
    const cls = root?.getAttribute('class') ?? '';
    expect(cls).toMatch(/(min-h-\[44px\]|tv-tap-target)/);
  });
});
