import { provideHttpClient } from '@angular/common/http';
import {
  HttpTestingController,
  provideHttpClientTesting,
} from '@angular/common/http/testing';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { API_BASE_URL } from '../api.tokens';
import {
  InsightsCardComponent,
  parseStandupMarkdown,
} from './insights-card.component';

const SAMPLE_REPORT = {
  markdown: [
    '## Completed in the last 24 hours',
    '1 task completed.',
    '- Fix OAuth redirect bug',
    '',
    '## Started or updated in the last 24 hours',
    '1 task in flight.',
    '- Refactor v2 endpoints',
    '',
    '## Blocked or stale',
    'No activity.',
  ].join('\n'),
  generatedAt: '2026-05-08T13:00:00.000Z',
};

describe('InsightsCardComponent (issue 13 wiring)', () => {
  let fixture: ComponentFixture<InsightsCardComponent>;
  let http: HttpTestingController;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [InsightsCardComponent],
      providers: [
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: API_BASE_URL, useValue: 'http://api.test' },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(InsightsCardComponent);
    http = TestBed.inject(HttpTestingController);
    fixture.detectChanges();
    await fixture.whenStable();
  });

  afterEach(() => http.verify());

  it('renders the placeholder copy and an enabled "Generate report" CTA in the idle state', () => {
    const root = fixture.nativeElement as HTMLElement;
    const card = root.querySelector('[data-testid="insights-card"]');
    expect(card).toBeTruthy();
    expect(card?.textContent).toContain('No standup yet');
    const cta = root.querySelector<HTMLButtonElement>(
      '[data-testid="insights-generate-report"]',
    );
    expect(cta).toBeTruthy();
    // Issue 13 enables the button — issue 05b shipped it disabled.
    expect(cta?.disabled).toBe(false);
  });

  it('exposes a markdown-render slot and a last-generated-at slot for issue 13', () => {
    const root = fixture.nativeElement as HTMLElement;
    expect(
      root.querySelector('[data-testid="insights-markdown-slot"]'),
    ).toBeTruthy();
    expect(
      root.querySelector('[data-testid="insights-last-generated-slot"]'),
    ).toBeTruthy();
  });

  it('uses the tv-card surface class', () => {
    const card = (fixture.nativeElement as HTMLElement).querySelector(
      '[data-testid="insights-card"]',
    );
    expect(card?.getAttribute('class') ?? '').toMatch(/tv-card/);
  });

  it('CTA hits the 44px tap-target minimum', () => {
    const cta = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
      '[data-testid="insights-generate-report"]',
    );
    const cls = cta?.getAttribute('class') ?? '';
    expect(cls).toMatch(/(min-h-\[44px\]|tv-tap-target)/);
  });

  it('clicking "Generate report" fires GET /reports/standup and renders the three section headings + bullets', async () => {
    const root = fixture.nativeElement as HTMLElement;
    const cta = root.querySelector<HTMLButtonElement>(
      '[data-testid="insights-generate-report"]',
    );
    cta?.click();
    fixture.detectChanges();
    // Loading state shows first
    expect(
      root.querySelector('[data-testid="insights-loading"]'),
    ).toBeTruthy();

    const req = http.expectOne('http://api.test/reports/standup');
    expect(req.request.method).toBe('GET');
    req.flush(SAMPLE_REPORT);

    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();

    const headings = Array.from(
      root.querySelectorAll('[data-testid="insights-section-heading"]'),
    ).map((el) => el.textContent?.trim());
    expect(headings).toEqual([
      'Completed in the last 24 hours',
      'Started or updated in the last 24 hours',
      'Blocked or stale',
    ]);
    expect(root.textContent).toContain('Fix OAuth redirect bug');
    expect(root.textContent).toContain('Refactor v2 endpoints');
    expect(root.textContent).toContain('No activity.');
    // Last-generated slot is populated.
    const lastGen = root.querySelector(
      '[data-testid="insights-last-generated-slot"]',
    );
    expect(lastGen?.textContent).toMatch(/Generated/);
  });

  it('falls back to an error state when the API call fails', async () => {
    const root = fixture.nativeElement as HTMLElement;
    root
      .querySelector<HTMLButtonElement>('[data-testid="insights-generate-report"]')
      ?.click();
    fixture.detectChanges();
    http
      .expectOne('http://api.test/reports/standup')
      .flush('boom', { status: 500, statusText: 'Server Error' });
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    expect(root.querySelector('[data-testid="insights-error"]')).toBeTruthy();
  });
});

describe('parseStandupMarkdown (issue 13 helper)', () => {
  it('decomposes the canned standup shape into headings, paragraphs, and lists', () => {
    const blocks = parseStandupMarkdown(SAMPLE_REPORT.markdown);
    expect(blocks).toEqual([
      { kind: 'heading', text: 'Completed in the last 24 hours' },
      { kind: 'paragraph', text: '1 task completed.' },
      { kind: 'list', items: ['Fix OAuth redirect bug'] },
      { kind: 'heading', text: 'Started or updated in the last 24 hours' },
      { kind: 'paragraph', text: '1 task in flight.' },
      { kind: 'list', items: ['Refactor v2 endpoints'] },
      { kind: 'heading', text: 'Blocked or stale' },
      { kind: 'paragraph', text: 'No activity.' },
    ]);
  });

  it('treats unknown line shapes as paragraphs (no raw markdown syntax leaks)', () => {
    const blocks = parseStandupMarkdown('**bold prose** body');
    expect(blocks).toEqual([
      { kind: 'paragraph', text: '**bold prose** body' },
    ]);
  });

  it('handles consecutive bullets without blank lines between them', () => {
    const blocks = parseStandupMarkdown('- one\n- two\n- three');
    expect(blocks).toEqual([{ kind: 'list', items: ['one', 'two', 'three'] }]);
  });
});
