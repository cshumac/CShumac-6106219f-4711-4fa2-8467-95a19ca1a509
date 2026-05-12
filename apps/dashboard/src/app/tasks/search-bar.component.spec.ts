import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import {
  SEARCH_DEBOUNCE_MS,
  SearchBarComponent,
  type SearchEvent,
} from './search-bar.component';

/**
 * Dashboard runs in zoneless mode (`setupZonelessTestEnv`), so
 * `fakeAsync`/`tick` are not available — they rely on zone.js. We use
 * Jest's modern fake-timers API instead. `jest.advanceTimersByTime`
 * advances both `setTimeout` and `Date.now` so rxjs's `debounceTime`
 * (which schedules via `AsyncScheduler` → `setTimeout`) fires
 * deterministically.
 */
describe('SearchBarComponent', () => {
  let fixture: ComponentFixture<SearchBarComponent>;
  let http: HttpTestingController;

  beforeEach(async () => {
    jest.useFakeTimers();
    await TestBed.configureTestingModule({
      imports: [SearchBarComponent],
      providers: [provideHttpClient(), provideHttpClientTesting()],
    }).compileComponents();
    fixture = TestBed.createComponent(SearchBarComponent);
    http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
  });

  afterEach(() => {
    http.verify();
    jest.useRealTimers();
  });

  function el<T extends Element>(sel: string): T {
    const found = (fixture.nativeElement as HTMLElement).querySelector<T>(sel);
    if (!found) throw new Error(`Element not found: ${sel}`);
    return found;
  }

  function captureEmits(): SearchEvent[] {
    const emits: SearchEvent[] = [];
    fixture.componentInstance.searchChange.subscribe((e: SearchEvent) =>
      emits.push(e),
    );
    return emits;
  }

  function typeQ(value: string): void {
    const input = el<HTMLInputElement>('[data-testid="search-input"]');
    input.value = value;
    input.dispatchEvent(new Event('input'));
  }

  it('renders a search input + Keyword/Semantic toggle', () => {
    const root = fixture.nativeElement as HTMLElement;
    expect(root.querySelector('[data-testid="search-input"]')).toBeTruthy();
    expect(
      root.querySelector('[data-testid="search-mode-keyword"]'),
    ).toBeTruthy();
    expect(
      root.querySelector('[data-testid="search-mode-semantic"]'),
    ).toBeTruthy();
  });

  it('starts in keyword mode (visual default)', () => {
    const kw = el<HTMLButtonElement>('[data-testid="search-mode-keyword"]');
    const sm = el<HTMLButtonElement>('[data-testid="search-mode-semantic"]');
    expect(kw.getAttribute('aria-pressed')).toBe('true');
    expect(sm.getAttribute('aria-pressed')).toBe('false');
  });

  it('toggling to semantic flips the visual state', () => {
    el<HTMLButtonElement>('[data-testid="search-mode-semantic"]').click();
    fixture.detectChanges();
    expect(
      el<HTMLButtonElement>(
        '[data-testid="search-mode-semantic"]',
      ).getAttribute('aria-pressed'),
    ).toBe('true');
    expect(
      el<HTMLButtonElement>(
        '[data-testid="search-mode-keyword"]',
      ).getAttribute('aria-pressed'),
    ).toBe('false');
  });

  it('does NOT emit a search before the debounce window elapses (issue 09)', () => {
    const emits = captureEmits();
    typeQ('hel');
    jest.advanceTimersByTime(SEARCH_DEBOUNCE_MS - 1);
    expect(emits).toEqual([]);
    jest.advanceTimersByTime(2);
    expect(emits.length).toBe(1);
    expect(emits[0]).toEqual({ q: 'hel', mode: 'keyword' });
  });

  it('emits a debounced search event after the configured debounce delay (issue 09)', () => {
    const emits = captureEmits();
    typeQ('hello');
    jest.advanceTimersByTime(SEARCH_DEBOUNCE_MS + 1);
    expect(emits).toEqual([{ q: 'hello', mode: 'keyword' }]);
  });

  it('coalesces rapid keystrokes into a single emit at debounce edge (issue 09)', () => {
    const emits = captureEmits();
    typeQ('h');
    jest.advanceTimersByTime(50);
    typeQ('he');
    jest.advanceTimersByTime(50);
    typeQ('hello');
    jest.advanceTimersByTime(SEARCH_DEBOUNCE_MS + 1);
    expect(emits).toEqual([{ q: 'hello', mode: 'keyword' }]);
  });

  it('blank / whitespace-only q from idle does NOT fire a search emit (issue 09)', () => {
    const emits = captureEmits();
    typeQ('   ');
    jest.advanceTimersByTime(SEARCH_DEBOUNCE_MS + 50);
    expect(emits).toEqual([]);
  });

  it('clearing a previously-set q (back to empty) emits a `null` search event so the page restores the unsearched list', () => {
    const emits = captureEmits();
    typeQ('auth');
    jest.advanceTimersByTime(SEARCH_DEBOUNCE_MS + 1);
    expect(emits).toEqual([{ q: 'auth', mode: 'keyword' }]);
    typeQ('');
    jest.advanceTimersByTime(SEARCH_DEBOUNCE_MS + 1);
    expect(emits[emits.length - 1]).toBeNull();
  });

  it('mode toggle re-emits with the new mode when q is non-empty (issue 09)', () => {
    const emits = captureEmits();
    typeQ('auth');
    jest.advanceTimersByTime(SEARCH_DEBOUNCE_MS + 1);
    expect(emits[emits.length - 1]).toEqual({ q: 'auth', mode: 'keyword' });

    el<HTMLButtonElement>('[data-testid="search-mode-semantic"]').click();
    fixture.detectChanges();
    // mode flip with a non-empty q re-emits IMMEDIATELY, no debounce
    expect(emits[emits.length - 1]).toEqual({ q: 'auth', mode: 'semantic' });
  });

  it('mode toggle with blank q does NOT fire a search emit', () => {
    const emits = captureEmits();
    el<HTMLButtonElement>('[data-testid="search-mode-semantic"]').click();
    fixture.detectChanges();
    jest.advanceTimersByTime(SEARCH_DEBOUNCE_MS + 1);
    expect(emits).toEqual([]);
  });

  it('the component itself never fires an HTTP request (the page wires the fetch)', () => {
    typeQ('auth');
    jest.advanceTimersByTime(SEARCH_DEBOUNCE_MS + 1);
    el<HTMLButtonElement>('[data-testid="search-mode-semantic"]').click();
    fixture.detectChanges();
    jest.advanceTimersByTime(SEARCH_DEBOUNCE_MS + 1);
    http.expectNone(() => true);
  });

  it('all interactive controls hit the 44px tap-target minimum', () => {
    const root = fixture.nativeElement as HTMLElement;
    const ctrls = root.querySelectorAll('input, button');
    ctrls.forEach((c) => {
      const cls = (c as HTMLElement).getAttribute('class') ?? '';
      expect(cls).toMatch(/(min-h-\[44px\]|tv-tap-target)/);
    });
  });
});
