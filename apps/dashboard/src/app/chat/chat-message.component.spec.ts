import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type { TaskRef } from '@turbo-vets-init/data';
import { ChatMessageComponent } from './chat-message.component';

describe('ChatMessageComponent (issue 08)', () => {
  let fixture: ComponentFixture<ChatMessageComponent>;
  let component: ChatMessageComponent;

  async function setup(props: {
    role: 'user' | 'assistant';
    content: string;
    sources?: TaskRef[];
    streaming?: boolean;
  }): Promise<void> {
    await TestBed.configureTestingModule({
      imports: [ChatMessageComponent],
      providers: [provideRouter([])],
    }).compileComponents();
    fixture = TestBed.createComponent(ChatMessageComponent);
    component = fixture.componentInstance;
    fixture.componentRef.setInput('role', props.role);
    fixture.componentRef.setInput('content', props.content);
    fixture.componentRef.setInput('sources', props.sources ?? null);
    fixture.componentRef.setInput('streaming', props.streaming ?? false);
    fixture.detectChanges();
    await fixture.whenStable();
  }

  function el<T extends Element>(selector: string): T | null {
    return (fixture.nativeElement as HTMLElement).querySelector<T>(selector);
  }

  it('renders the message content for the user role bubble', async () => {
    await setup({ role: 'user', content: 'What tasks are mine?' });
    const bubble = el<HTMLElement>('[data-testid="chat-message-bubble"]');
    expect(bubble).toBeTruthy();
    expect(bubble?.textContent).toContain('What tasks are mine?');
  });

  it('renders the assistant bubble with role-specific styling', async () => {
    await setup({ role: 'assistant', content: 'A grounded answer.' });
    const root = el<HTMLElement>('[data-testid="chat-message"]');
    expect(root?.getAttribute('data-role')).toBe('assistant');
  });

  it('updates the visible content when the input signal changes (incremental token render)', async () => {
    await setup({ role: 'assistant', content: 'Hello', streaming: true });
    let bubble = el<HTMLElement>('[data-testid="chat-message-bubble"]');
    expect(bubble?.textContent).toContain('Hello');

    fixture.componentRef.setInput('content', 'Hello world');
    fixture.detectChanges();
    await fixture.whenStable();
    bubble = el<HTMLElement>('[data-testid="chat-message-bubble"]');
    expect(bubble?.textContent).toContain('Hello world');
  });

  it('shows a streaming indicator (caret/spinner) while streaming=true and removes it once streaming flips false', async () => {
    await setup({
      role: 'assistant',
      content: 'partial',
      streaming: true,
    });
    expect(el('[data-testid="chat-message-streaming"]')).toBeTruthy();

    fixture.componentRef.setInput('streaming', false);
    fixture.detectChanges();
    await fixture.whenStable();
    expect(el('[data-testid="chat-message-streaming"]')).toBeNull();
  });

  it('does NOT render the source-cards region when sources is null or empty', async () => {
    await setup({
      role: 'assistant',
      content: 'No grounding yet.',
      sources: [],
    });
    expect(el('[data-testid="chat-message-sources"]')).toBeNull();
  });

  it('renders a source-card for each TaskRef in sources', async () => {
    const sources: TaskRef[] = [
      { taskId: 't-1', title: 'Anchor A', snippet: 'snippet a' },
      { taskId: 't-2', title: 'Anchor B', snippet: 'snippet b' },
    ];
    await setup({
      role: 'assistant',
      content: 'Grounded answer.',
      sources,
    });
    const cards = (fixture.nativeElement as HTMLElement).querySelectorAll(
      '[data-testid="source-card"]',
    );
    expect(cards.length).toBe(2);
    expect((cards[0] as HTMLElement).textContent).toContain('Anchor A');
    expect((cards[1] as HTMLElement).textContent).toContain('Anchor B');
    void component;
  });

  it('does NOT render source cards on a user-role message even if sources is provided (defensive)', async () => {
    await setup({
      role: 'user',
      content: 'q',
      sources: [{ taskId: 't-1', title: 'A', snippet: 'b' }],
    });
    expect(el('[data-testid="chat-message-sources"]')).toBeNull();
  });

  it('escapes raw HTML in content (defense-in-depth — Angular text interpolation, no innerHTML)', async () => {
    await setup({
      role: 'assistant',
      content: '<script>alert("x")</script> ok',
    });
    const root = el<HTMLElement>('[data-testid="chat-message"]');
    // The literal <script> tag must not have executed nor become a child element.
    expect(root?.querySelector('script')).toBeNull();
    // The text is rendered verbatim (Angular interpolation escapes it on render).
    expect(root?.textContent).toContain('<script>');
  });
});
