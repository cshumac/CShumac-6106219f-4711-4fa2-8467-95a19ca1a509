import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ChatPanelStateService } from './chat-panel.state';
import { ChatTriggerComponent } from './chat-trigger.component';

describe('ChatTriggerComponent', () => {
  let fixture: ComponentFixture<ChatTriggerComponent>;
  let state: ChatPanelStateService;

  beforeEach(async () => {
    await TestBed.configureTestingModule({
      imports: [ChatTriggerComponent],
    }).compileComponents();
    fixture = TestBed.createComponent(ChatTriggerComponent);
    state = TestBed.inject(ChatPanelStateService);
    fixture.detectChanges();
    await fixture.whenStable();
  });

  it('renders a button with data-testid="chat-trigger"', () => {
    const btn = (fixture.nativeElement as HTMLElement).querySelector(
      '[data-testid="chat-trigger"]',
    );
    expect(btn).toBeTruthy();
  });

  it('clicking toggles ChatPanelStateService.open', async () => {
    expect(state.open()).toBe(false);
    const btn = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
      '[data-testid="chat-trigger"]',
    );
    btn?.click();
    await fixture.whenStable();
    expect(state.open()).toBe(true);
    btn?.click();
    await fixture.whenStable();
    expect(state.open()).toBe(false);
  });

  it('reflects open state via aria-expanded', async () => {
    const btn = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
      '[data-testid="chat-trigger"]',
    );
    expect(btn?.getAttribute('aria-expanded')).toBe('false');
    state.openPanel();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(btn?.getAttribute('aria-expanded')).toBe('true');
  });

  it('has a labelled aria-label so screen readers announce intent', () => {
    const btn = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
      '[data-testid="chat-trigger"]',
    );
    const label = btn?.getAttribute('aria-label') ?? '';
    expect(label.toLowerCase()).toMatch(/chat|assistant/);
  });

  it('hits the 44px tap-target minimum', () => {
    const btn = (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>(
      '[data-testid="chat-trigger"]',
    );
    const cls = btn?.getAttribute('class') ?? '';
    expect(cls).toMatch(/(min-h-\[44px\]|tv-tap-target)/);
  });
});
