import { OverlayContainer } from '@angular/cdk/overlay';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';
import type {
  ChatHistoryPage,
  ChatIntentResponse,
  Task,
  TaskRef,
} from '@turbo-vets-init/data';
import { Subject, of, throwError } from 'rxjs';
import { ChatPanelShellComponent } from './chat-panel-shell.component';
import { ChatPanelStateService } from './chat-panel.state';
import { ChatService, type ChatStreamEvent } from './chat.service';

function panelInDom(): HTMLElement | null {
  return document.body.querySelector<HTMLElement>('[data-testid="chat-panel"]');
}

function withinPanel(testid: string): HTMLElement | null {
  return document.body.querySelector<HTMLElement>(`[data-testid="${testid}"]`);
}

function withinPanelAll(testid: string): HTMLElement[] {
  return Array.from(
    document.body.querySelectorAll<HTMLElement>(`[data-testid="${testid}"]`),
  );
}

describe('ChatPanelShellComponent', () => {
  let fixture: ComponentFixture<ChatPanelShellComponent>;
  let state: ChatPanelStateService;
  let overlayContainer: OverlayContainer;
  let chatService: {
    history: jest.Mock;
    streamAsk: jest.Mock;
    intent: jest.Mock;
    confirmCreate: jest.Mock;
    confirmUpdate: jest.Mock;
    confirmDelete: jest.Mock;
  };

  beforeEach(async () => {
    chatService = {
      history: jest.fn().mockReturnValue(
        of({ rows: [], nextCursor: null, limit: 10 } as ChatHistoryPage),
      ),
      streamAsk: jest.fn(),
      // Issue 14 — every send now goes through /chat/intent first. The
      // existing streaming tests mock the intent path to a `query`
      // classification so the panel falls through to streamAsk verbatim.
      intent: jest.fn().mockReturnValue(
        of({ intent: 'query' } as ChatIntentResponse),
      ),
      confirmCreate: jest.fn(),
      confirmUpdate: jest.fn(),
      confirmDelete: jest.fn(),
    };
    await TestBed.configureTestingModule({
      imports: [ChatPanelShellComponent],
      providers: [
        provideRouter([{ path: 'tasks/:id', children: [] }]),
        { provide: ChatService, useValue: chatService },
      ],
    }).compileComponents();
    fixture = TestBed.createComponent(ChatPanelShellComponent);
    state = TestBed.inject(ChatPanelStateService);
    overlayContainer = TestBed.inject(OverlayContainer);
    fixture.detectChanges();
    await fixture.whenStable();
  });

  afterEach(() => {
    overlayContainer.ngOnDestroy();
    state.closePanel();
  });

  it('renders no panel in the DOM when closed', () => {
    expect(panelInDom()).toBeNull();
  });

  it('attaches the panel via cdk-overlay when ChatPanelStateService.open=true', async () => {
    state.openPanel();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(panelInDom()).toBeTruthy();
  });

  it('detaches the panel when ChatPanelStateService.open flips back to false', async () => {
    state.openPanel();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(panelInDom()).toBeTruthy();
    state.closePanel();
    fixture.detectChanges();
    await fixture.whenStable();
    expect(panelInDom()).toBeNull();
  });

  describe('when open, the slot contract for downstream issues', () => {
    beforeEach(async () => {
      state.openPanel();
      fixture.detectChanges();
      await fixture.whenStable();
    });

    it('exposes the header, messages, draft, sources, and input regions as data-testid hosts', () => {
      expect(withinPanel('chat-panel-header')).toBeTruthy();
      expect(withinPanel('chat-panel-messages')).toBeTruthy();
      expect(withinPanel('chat-panel-draft')).toBeTruthy();
      expect(withinPanel('chat-panel-sources')).toBeTruthy();
      expect(withinPanel('chat-panel-input')).toBeTruthy();
    });

    it('renders an empty-state placeholder + 3 suggested prompts inside the messages region when no message has been sent', () => {
      const msgs = withinPanel('chat-panel-messages');
      expect(msgs?.textContent).toContain('How can I help?');
      const prompts = withinPanelAll('chat-suggested-prompt');
      expect(prompts).toHaveLength(3);
    });

    it('renders an enabled input + send button (issue 08 wires the streaming behavior)', () => {
      const input = withinPanel('chat-panel-input');
      const inputEl = input?.querySelector('input') as HTMLInputElement | null;
      const sendEl = input?.querySelector('button') as HTMLButtonElement | null;
      expect(inputEl).toBeTruthy();
      expect(sendEl).toBeTruthy();
      // 08 unlocks both controls; the send button is disabled only when
      // the input is empty (a separate test below covers that).
      expect(inputEl?.disabled).toBe(false);
    });

    it('draft region stays empty until /chat/intent surfaces a create_task draft (issue 14 wires this)', () => {
      const draft = withinPanel('chat-panel-draft');
      // Initially empty — the draft card mounts only on a create_task
      // intent classification (asserted in the chat-create flow describe
      // below).
      expect(draft?.querySelector('[data-testid="chat-draft-card"]')).toBeNull();
    });

    it('close button in the header invokes ChatPanelStateService.closePanel', async () => {
      const closeBtn = withinPanel('chat-panel-close') as HTMLButtonElement | null;
      expect(closeBtn).toBeTruthy();
      closeBtn?.click();
      fixture.detectChanges();
      await fixture.whenStable();
      expect(state.open()).toBe(false);
      expect(panelInDom()).toBeNull();
    });

    it('panel is anchored to the right side and full-height (slide-in-from-right contract)', () => {
      const panel = panelInDom();
      const cls = panel?.getAttribute('class') ?? '';
      expect(cls).toMatch(/(h-screen|h-full|inset-y-0)/);
    });

    it('every interactive control inside the panel meets the 44px tap target', () => {
      const panel = panelInDom();
      const controls = panel?.querySelectorAll('button, input, [role="button"]') ?? [];
      expect(controls.length).toBeGreaterThan(0);
      controls.forEach((c) => {
        const cls = (c as HTMLElement).getAttribute('class') ?? '';
        expect(cls).toMatch(/(min-h-\[44px\]|tv-tap-target)/);
      });
    });
  });

  // ─────────────────────────────────────────────────────────────────
  // Streaming wiring (issue 08)
  // ─────────────────────────────────────────────────────────────────

  describe('streaming wiring (issue 08)', () => {
    beforeEach(async () => {
      state.openPanel();
      fixture.detectChanges();
      await fixture.whenStable();
    });

    function getInput(): HTMLInputElement {
      return withinPanel('chat-panel-input')?.querySelector(
        'input',
      ) as HTMLInputElement;
    }

    function getSend(): HTMLButtonElement {
      return withinPanel('chat-panel-input')?.querySelector(
        'button',
      ) as HTMLButtonElement;
    }

    function setInputValue(v: string): void {
      const inp = getInput();
      inp.value = v;
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      fixture.detectChanges();
    }

    it('clicking a suggested prompt populates the input AND triggers send (REQ-AI-FE-006)', async () => {
      const subj = new Subject<ChatStreamEvent>();
      chatService.streamAsk.mockReturnValue(subj.asObservable());
      const prompt = withinPanelAll(
        'chat-suggested-prompt',
      )[0] as HTMLButtonElement;
      const promptText = prompt.textContent?.trim() ?? '';
      expect(promptText.length).toBeGreaterThan(0);

      prompt.click();
      fixture.detectChanges();
      await fixture.whenStable();
      expect(chatService.streamAsk).toHaveBeenCalledTimes(1);
      const [message] = chatService.streamAsk.mock.calls[0];
      expect(message).toBe(promptText);
    });

    it('typing a question + clicking Send invokes ChatService.streamAsk(message)', async () => {
      const subj = new Subject<ChatStreamEvent>();
      chatService.streamAsk.mockReturnValue(subj.asObservable());
      setInputValue('What tasks are mine?');
      getSend().click();
      fixture.detectChanges();
      await fixture.whenStable();

      expect(chatService.streamAsk).toHaveBeenCalledTimes(1);
      const [message] = chatService.streamAsk.mock.calls[0];
      expect(message).toBe('What tasks are mine?');
    });

    it('appends one user message bubble immediately on send (BEFORE any token arrives)', async () => {
      const subj = new Subject<ChatStreamEvent>();
      chatService.streamAsk.mockReturnValue(subj.asObservable());
      setInputValue('What tasks are mine?');
      getSend().click();
      fixture.detectChanges();
      await fixture.whenStable();

      const msgs = withinPanelAll('chat-message');
      expect(msgs.length).toBeGreaterThanOrEqual(1);
      const firstMsg = msgs[0];
      expect(firstMsg.getAttribute('data-role')).toBe('user');
      expect(firstMsg.textContent).toContain('What tasks are mine?');
    });

    it('renders incoming token frames into the assistant message bubble incrementally', async () => {
      const subj = new Subject<ChatStreamEvent>();
      chatService.streamAsk.mockReturnValue(subj.asObservable());
      setInputValue('q');
      getSend().click();
      fixture.detectChanges();
      await fixture.whenStable();

      subj.next({ type: 'token', text: 'Hello' });
      fixture.detectChanges();
      await fixture.whenStable();
      const assistant1 = withinPanelAll('chat-message').find(
        (m) => m.getAttribute('data-role') === 'assistant',
      );
      expect(assistant1?.textContent).toContain('Hello');

      subj.next({ type: 'token', text: ' world' });
      fixture.detectChanges();
      await fixture.whenStable();
      const assistant2 = withinPanelAll('chat-message').find(
        (m) => m.getAttribute('data-role') === 'assistant',
      );
      expect(assistant2?.textContent).toContain('Hello world');
    });

    it('renders source cards beneath the assistant message after the done frame arrives', async () => {
      const subj = new Subject<ChatStreamEvent>();
      chatService.streamAsk.mockReturnValue(subj.asObservable());
      setInputValue('q');
      getSend().click();
      fixture.detectChanges();
      await fixture.whenStable();

      subj.next({ type: 'token', text: 'final answer' });
      const sources: TaskRef[] = [
        { taskId: 't-9', title: 'Found it', snippet: 'snippet body' },
      ];
      subj.next({ type: 'done', sources });
      subj.complete();
      fixture.detectChanges();
      await fixture.whenStable();

      const cards = withinPanelAll('source-card');
      expect(cards).toHaveLength(1);
      expect(cards[0].textContent).toContain('Found it');
    });

    it('on 401 (unauthorized) renders a session-expired notice AND no partial token text', async () => {
      const subj = new Subject<ChatStreamEvent>();
      chatService.streamAsk.mockReturnValue(subj.asObservable());
      setInputValue('q');
      getSend().click();
      fixture.detectChanges();
      await fixture.whenStable();

      // Simulate the chat service erroring on 401 BEFORE any token frame.
      subj.error({ kind: 'unauthorized' });
      fixture.detectChanges();
      await fixture.whenStable();

      // The session-expired notice is visible.
      const notice = withinPanel('chat-session-expired');
      expect(notice).toBeTruthy();
      // No assistant text was streamed in.
      const assistant = withinPanelAll('chat-message').find(
        (m) => m.getAttribute('data-role') === 'assistant',
      );
      const bubble = assistant?.querySelector(
        '[data-testid="chat-message-bubble"]',
      ) as HTMLElement | null;
      // Either no assistant message rendered, OR its bubble is empty.
      expect((bubble?.textContent ?? '').trim()).toBe('');
    });

    it('does NOT call streamAsk when the input is empty (Send is a no-op)', async () => {
      setInputValue('   ');
      getSend().click();
      fixture.detectChanges();
      await fixture.whenStable();
      expect(chatService.streamAsk).not.toHaveBeenCalled();
    });

    it('passes the last 5 prior turns as conversation history (REQ-AI-FE-005 multi-turn memory)', async () => {
      // Run 6 prior turns; the 7th should pass the LAST 5 as history.
      const turns = ['q1', 'q2', 'q3', 'q4', 'q5', 'q6'];
      for (const t of turns) {
        const s = new Subject<ChatStreamEvent>();
        chatService.streamAsk.mockReturnValueOnce(s.asObservable());
        setInputValue(t);
        getSend().click();
        fixture.detectChanges();
        await fixture.whenStable();
        s.next({ type: 'token', text: `reply-${t}` });
        s.next({ type: 'done', sources: [] });
        s.complete();
        fixture.detectChanges();
        await fixture.whenStable();
      }

      const finalSubj = new Subject<ChatStreamEvent>();
      chatService.streamAsk.mockReturnValueOnce(finalSubj.asObservable());
      setInputValue('q7');
      getSend().click();
      fixture.detectChanges();
      await fixture.whenStable();

      const lastCall = chatService.streamAsk.mock.calls.at(-1);
      const history = lastCall?.[1] as Array<{
        role: 'user' | 'assistant';
        content: string;
      }>;
      expect(Array.isArray(history)).toBe(true);
      // Last 5 user+assistant exchanges = 10 turns (5 user + 5 assistant).
      expect(history.length).toBe(10);
      // The very first turn ("q1" + reply) is NOT in the trimmed window.
      expect(history.find((h) => h.content === 'q1')).toBeUndefined();
      // The most recent prior turn ("q6") IS in the window.
      expect(history.find((h) => h.content === 'q6')).toBeDefined();
    });

    it('hydrates prior chat rows once when the panel opens empty', async () => {
      const page: ChatHistoryPage = {
        // Server history is newest-first; the panel should render oldest-first.
        rows: [
          {
            id: 'assistant-old',
            userId: 'u',
            orgId: 'org-a',
            role: 'assistant',
            content: 'Previous answer',
            sources: [
              {
                taskId: 'task-api-001',
                title: 'API v2 endpoint refactor',
                snippet: 'v2 contract',
                similarity: 1,
              },
            ],
            createdAt: new Date('2026-05-11T00:01:00.000Z'),
          },
          {
            id: 'user-old',
            userId: 'u',
            orgId: 'org-a',
            role: 'user',
            content: 'Previous question',
            sources: null,
            createdAt: new Date('2026-05-11T00:00:00.000Z'),
          },
        ],
        nextCursor: null,
        limit: 10,
      };

      // Recreate the component so this test controls the first-open history response.
      fixture.destroy();
      state.closePanel();
      chatService.history.mockClear();
      chatService.history.mockReturnValue(of(page));
      fixture = TestBed.createComponent(ChatPanelShellComponent);
      fixture.detectChanges();
      await fixture.whenStable();
      state.openPanel();
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      await fixture.whenStable();

      expect(chatService.history).toHaveBeenCalledTimes(1);
      expect(chatService.history).toHaveBeenCalledWith(10);
      const messages = withinPanelAll('chat-message');
      expect(messages).toHaveLength(2);
      expect(messages[0].textContent).toContain('Previous question');
      expect(messages[1].textContent).toContain('Previous answer');
      expect(withinPanelAll('source-card')).toHaveLength(1);
    });

    it('includes hydrated rows in the next streamAsk history payload', async () => {
      const page: ChatHistoryPage = {
        rows: [
          {
            id: 'assistant-old',
            userId: 'u',
            orgId: 'org-a',
            role: 'assistant',
            content: 'Prior answer',
            sources: [],
            createdAt: new Date('2026-05-11T00:01:00.000Z'),
          },
          {
            id: 'user-old',
            userId: 'u',
            orgId: 'org-a',
            role: 'user',
            content: 'Prior question',
            sources: null,
            createdAt: new Date('2026-05-11T00:00:00.000Z'),
          },
        ],
        nextCursor: null,
        limit: 10,
      };
      fixture.destroy();
      state.closePanel();
      chatService.history.mockClear();
      chatService.history.mockReturnValue(of(page));
      fixture = TestBed.createComponent(ChatPanelShellComponent);
      fixture.detectChanges();
      await fixture.whenStable();
      state.openPanel();
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      await fixture.whenStable();

      const finalSubj = new Subject<ChatStreamEvent>();
      chatService.streamAsk.mockReturnValueOnce(finalSubj.asObservable());
      setInputValue("What's been blocking the API refactor?");
      getSend().click();
      fixture.detectChanges();
      await fixture.whenStable();

      const history = chatService.streamAsk.mock.calls.at(-1)?.[1] as Array<{
        role: 'user' | 'assistant';
        content: string;
      }>;
      expect(history).toEqual([
        { role: 'user', content: 'Prior question' },
        { role: 'assistant', content: 'Prior answer' },
      ]);
    });

    it('does not duplicate hydrated messages after close and reopen', async () => {
      const page: ChatHistoryPage = {
        rows: [
          {
            id: 'user-old',
            userId: 'u',
            orgId: 'org-a',
            role: 'user',
            content: 'Only once',
            sources: null,
            createdAt: new Date('2026-05-11T00:00:00.000Z'),
          },
        ],
        nextCursor: null,
        limit: 10,
      };
      fixture.destroy();
      state.closePanel();
      chatService.history.mockClear();
      chatService.history.mockReturnValue(of(page));
      fixture = TestBed.createComponent(ChatPanelShellComponent);
      fixture.detectChanges();
      await fixture.whenStable();

      state.openPanel();
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      await fixture.whenStable();
      state.closePanel();
      fixture.detectChanges();
      await fixture.whenStable();
      state.openPanel();
      fixture.detectChanges();
      await fixture.whenStable();
      fixture.detectChanges();
      await fixture.whenStable();

      expect(chatService.history).toHaveBeenCalledTimes(1);
      expect(withinPanelAll('chat-message')).toHaveLength(1);
      expect(withinPanel('chat-panel-messages')?.textContent).toContain(
        'Only once',
      );
    });
  });

  // ─────────────────────────────────────────────────────────────────
  // Chat-create flow (issue 14 — REQ-AI-EVAL-M1-005)
  // ─────────────────────────────────────────────────────────────────

  describe('chat-create flow (issue 14)', () => {
    beforeEach(async () => {
      state.openPanel();
      fixture.detectChanges();
      await fixture.whenStable();
    });

    function getInput(): HTMLInputElement {
      return withinPanel('chat-panel-input')?.querySelector(
        'input',
      ) as HTMLInputElement;
    }

    function getSend(): HTMLButtonElement {
      return withinPanel('chat-panel-input')?.querySelector(
        'button',
      ) as HTMLButtonElement;
    }

    function setInputValue(v: string): void {
      const inp = getInput();
      inp.value = v;
      inp.dispatchEvent(new Event('input', { bubbles: true }));
      fixture.detectChanges();
    }

    const createDraft = {
      title: 'Fix the SSL cert',
      description: null,
      category: 'Engineering',
      priority: 'high' as const,
      tags: ['security'],
      estimatedEffort: 2,
    };

    it('renders the draft card in the chat-panel-draft slot when /chat/intent returns create_task', async () => {
      chatService.intent.mockReturnValue(
        of({ intent: 'create_task', draft: createDraft } as ChatIntentResponse),
      );
      setInputValue('Create a task to fix the SSL cert');
      getSend().click();
      fixture.detectChanges();
      await fixture.whenStable();

      const draftSlot = withinPanel('chat-panel-draft');
      const card = draftSlot?.querySelector('[data-testid="chat-draft-card"]');
      expect(card).toBeTruthy();
      expect(card?.textContent).toContain('Fix the SSL cert');
    });

    it('does NOT call streamAsk when intent=create_task (the chat answer flow is skipped)', async () => {
      chatService.intent.mockReturnValue(
        of({ intent: 'create_task', draft: createDraft } as ChatIntentResponse),
      );
      setInputValue('Create a task to fix the SSL cert');
      getSend().click();
      fixture.detectChanges();
      await fixture.whenStable();

      expect(chatService.streamAsk).not.toHaveBeenCalled();
    });

    it('falls through to streamAsk when intent=query (regular RAG chat path)', async () => {
      const subj = new Subject<ChatStreamEvent>();
      chatService.streamAsk.mockReturnValue(subj.asObservable());
      chatService.intent.mockReturnValue(
        of({ intent: 'query' } as ChatIntentResponse),
      );
      setInputValue('What tasks do I have?');
      getSend().click();
      fixture.detectChanges();
      await fixture.whenStable();

      expect(chatService.streamAsk).toHaveBeenCalledTimes(1);
      const card = document.body.querySelector(
        '[data-testid="chat-draft-card"]',
      );
      expect(card).toBeNull();
    });

    it('Confirm button calls confirmCreate(draft) and removes the card on success', async () => {
      const subj = new Subject<Task>();
      chatService.intent.mockReturnValue(
        of({ intent: 'create_task', draft: createDraft } as ChatIntentResponse),
      );
      chatService.confirmCreate.mockReturnValue(subj.asObservable());
      setInputValue('Create a task to fix the SSL cert');
      getSend().click();
      fixture.detectChanges();
      await fixture.whenStable();

      const confirm = document.body.querySelector(
        '[data-testid="chat-draft-confirm"]',
      ) as HTMLButtonElement | null;
      expect(confirm).toBeTruthy();
      confirm?.click();
      fixture.detectChanges();
      await fixture.whenStable();

      expect(chatService.confirmCreate).toHaveBeenCalledTimes(1);
      const arg = chatService.confirmCreate.mock.calls[0][0];
      expect(arg.title).toBe('Fix the SSL cert');

      // Resolve the create with a Task — card should disappear.
      subj.next({ id: 't-1', title: 'Fix the SSL cert' } as unknown as Task);
      subj.complete();
      fixture.detectChanges();
      await fixture.whenStable();
      const cardAfter = document.body.querySelector(
        '[data-testid="chat-draft-card"]',
      );
      expect(cardAfter).toBeNull();
    });

    it('Cancel button clears the draft without calling confirmCreate (no DB write)', async () => {
      chatService.intent.mockReturnValue(
        of({ intent: 'create_task', draft: createDraft } as ChatIntentResponse),
      );
      setInputValue('Create a task to fix the SSL cert');
      getSend().click();
      fixture.detectChanges();
      await fixture.whenStable();

      const cancel = document.body.querySelector(
        '[data-testid="chat-draft-cancel"]',
      ) as HTMLButtonElement | null;
      cancel?.click();
      fixture.detectChanges();
      await fixture.whenStable();

      expect(chatService.confirmCreate).not.toHaveBeenCalled();
      const cardAfter = document.body.querySelector(
        '[data-testid="chat-draft-card"]',
      );
      expect(cardAfter).toBeNull();
    });

    it('shows an error message + keeps the card mounted when confirmCreate fails (user can retry or cancel)', async () => {
      chatService.intent.mockReturnValue(
        of({ intent: 'create_task', draft: createDraft } as ChatIntentResponse),
      );
      chatService.confirmCreate.mockReturnValue(
        throwError(() => ({ kind: 'error', status: 502 })),
      );
      setInputValue('Create a task to fix the SSL cert');
      getSend().click();
      fixture.detectChanges();
      await fixture.whenStable();

      const confirm = document.body.querySelector(
        '[data-testid="chat-draft-confirm"]',
      ) as HTMLButtonElement | null;
      confirm?.click();
      fixture.detectChanges();
      await fixture.whenStable();

      const err = document.body.querySelector(
        '[data-testid="chat-draft-error"]',
      );
      expect(err).toBeTruthy();
      // Card still mounted so the user can cancel or retry.
      const card = document.body.querySelector(
        '[data-testid="chat-draft-card"]',
      );
      expect(card).toBeTruthy();
    });

    it('on /chat/intent error (e.g., 502) renders a stream-error notice without a draft card', async () => {
      chatService.intent.mockReturnValue(
        throwError(() => ({ kind: 'error', status: 502 })),
      );
      setInputValue('Create a task to fix the SSL cert');
      getSend().click();
      fixture.detectChanges();
      await fixture.whenStable();

      const card = document.body.querySelector(
        '[data-testid="chat-draft-card"]',
      );
      expect(card).toBeNull();
      expect(chatService.streamAsk).not.toHaveBeenCalled();
      expect(withinPanel('chat-stream-error')).toBeTruthy();
    });

    it('on /chat/intent 401 renders the session-expired notice', async () => {
      chatService.intent.mockReturnValue(
        throwError(() => ({ kind: 'unauthorized', status: 401 })),
      );
      setInputValue('Create a task');
      getSend().click();
      fixture.detectChanges();
      await fixture.whenStable();

      expect(withinPanel('chat-session-expired')).toBeTruthy();
    });

    it('renders an update confirmation card and calls confirmUpdate only after explicit confirm', async () => {
      const updateDraft = {
        taskId: 't-1',
        title: 'Fix SSL cert',
        changes: { priority: 'high' as const },
      };
      const subj = new Subject<Task>();
      chatService.intent.mockReturnValue(
        of({ intent: 'update_task', draft: updateDraft }),
      );
      chatService.confirmUpdate.mockReturnValue(subj.asObservable());

      setInputValue('Make the SSL cert task high priority');
      getSend().click();
      fixture.detectChanges();
      await fixture.whenStable();

      const card = document.body.querySelector(
        '[data-testid="chat-confirmation-card"]',
      );
      expect(card).toBeTruthy();
      expect(card?.textContent).toContain('Fix SSL cert');
      expect(chatService.confirmUpdate).not.toHaveBeenCalled();

      const confirm = document.body.querySelector(
        '[data-testid="chat-confirmation-confirm"]',
      ) as HTMLButtonElement | null;
      confirm?.click();
      fixture.detectChanges();
      await fixture.whenStable();

      expect(chatService.confirmUpdate).toHaveBeenCalledWith(updateDraft);
      subj.next({ id: 't-1', title: 'Fix SSL cert' } as unknown as Task);
      subj.complete();
      fixture.detectChanges();
      await fixture.whenStable();
      expect(
        document.body.querySelector('[data-testid="chat-confirmation-card"]'),
      ).toBeNull();
    });

    it('canceling an update confirmation is a no-op', async () => {
      chatService.intent.mockReturnValue(
        of({
          intent: 'update_task',
          draft: {
            taskId: 't-1',
            title: 'Fix SSL cert',
            changes: { status: 'done' as const },
          },
        }),
      );

      setInputValue('Mark the SSL cert task done');
      getSend().click();
      fixture.detectChanges();
      await fixture.whenStable();

      const cancel = document.body.querySelector(
        '[data-testid="chat-confirmation-cancel"]',
      ) as HTMLButtonElement | null;
      cancel?.click();
      fixture.detectChanges();
      await fixture.whenStable();

      expect(chatService.confirmUpdate).not.toHaveBeenCalled();
      expect(
        document.body.querySelector('[data-testid="chat-confirmation-card"]'),
      ).toBeNull();
    });

    it('renders a delete confirmation card and calls confirmDelete only after explicit confirm', async () => {
      const deleteDraft = {
        taskId: 't-2',
        title: 'Obsolete task',
        reason: 'Duplicate request',
      };
      const subj = new Subject<void>();
      chatService.intent.mockReturnValue(
        of({ intent: 'delete_task', draft: deleteDraft }),
      );
      chatService.confirmDelete.mockReturnValue(subj.asObservable());

      setInputValue('Delete the obsolete task');
      getSend().click();
      fixture.detectChanges();
      await fixture.whenStable();

      expect(
        document.body.querySelector('[data-testid="chat-confirmation-card"]'),
      ).toBeTruthy();
      expect(chatService.confirmDelete).not.toHaveBeenCalled();

      const confirm = document.body.querySelector(
        '[data-testid="chat-confirmation-confirm"]',
      ) as HTMLButtonElement | null;
      confirm?.click();
      fixture.detectChanges();
      await fixture.whenStable();

      expect(chatService.confirmDelete).toHaveBeenCalledWith(deleteDraft);
      subj.next();
      subj.complete();
      fixture.detectChanges();
      await fixture.whenStable();
      expect(
        document.body.querySelector('[data-testid="chat-confirmation-card"]'),
      ).toBeNull();
    });
  });
});
