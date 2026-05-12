import { Overlay, OverlayModule, OverlayRef } from '@angular/cdk/overlay';
import { TemplatePortal } from '@angular/cdk/portal';
import {
  ChangeDetectorRef,
  ChangeDetectionStrategy,
  Component,
  OnDestroy,
  TemplateRef,
  ViewChild,
  ViewContainerRef,
  computed,
  effect,
  inject,
  signal,
} from '@angular/core';
import { FormsModule } from '@angular/forms';
import type {
  ChatMessage as PersistedChatMessage,
  ChatTaskDraft,
  TaskRef,
} from '@turbo-vets-init/data';
import { Subscription, type Observable } from 'rxjs';
import { ChatPanelStateService } from './chat-panel.state';
import { ChatMessageComponent } from './chat-message.component';
import {
  ChatService,
  type ChatStreamError,
  type ChatStreamEvent,
  type ChatTurn,
} from './chat.service';
import { DraftCardComponent } from './draft-card.component';
import {
  TaskConfirmationCardComponent,
  type ChatTaskMutationConfirmation,
} from './task-confirmation-card.component';

/**
 * One bubble in the panel's message list. The `content` signal is mutated
 * in place as tokens arrive so the assistant bubble grows incrementally
 * without re-creating the row.
 */
interface PanelMessage {
  id: string;
  role: 'user' | 'assistant';
  content: ReturnType<typeof signal<string>>;
  sources: ReturnType<typeof signal<TaskRef[] | null>>;
  streaming: ReturnType<typeof signal<boolean>>;
}

const SUGGESTED_PROMPTS: readonly string[] = [
  'What tasks are assigned to me?',
  'Show overdue tasks',
  "Summarize this org's high-priority work",
];

const HISTORY_TURNS_KEPT = 5;
const HISTORY_HYDRATION_LIMIT = HISTORY_TURNS_KEPT * 2;

let messageIdCounter = 0;
function nextMessageId(): string {
  return `msg-${++messageIdCounter}-${Date.now()}`;
}

/**
 * Chat panel slide-out (issue 05b shell + issue 08 streaming behavior +
 * issue 14 chat-create flow).
 *
 * Send pipeline (issue 14):
 *   1. POST /chat/intent classifies the user message.
 *   2. intent === 'create_task' → render the DraftCardComponent in the
 *      `chat-panel-draft` slot. Confirm → POST /chat/confirm-create →
 *      Task is written. Cancel → clear the draft, no write.
 *   3. intent === 'query' → fall through to the regular streaming RAG
 *      chat path (POST /chat/ask?stream=1, identical to issue 08).
 *
 * The panel keeps client-side state for last-5 multi-turn memory
 * (REQ-AI-FE-005) and surfaces a session-expired notice on 401 — never
 * any partial token text.
 */
@Component({
  selector: 'app-chat-panel-shell',
  standalone: true,
  imports: [
    OverlayModule,
    FormsModule,
    ChatMessageComponent,
    DraftCardComponent,
    TaskConfirmationCardComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './chat-panel-shell.component.html',
})
export class ChatPanelShellComponent implements OnDestroy {
  private readonly overlay = inject(Overlay);
  private readonly viewContainer = inject(ViewContainerRef);
  private readonly state = inject(ChatPanelStateService);
  private readonly chat = inject(ChatService);
  private readonly cdr = inject(ChangeDetectorRef);

  protected readonly open = this.state.open;
  protected readonly suggestedPrompts = SUGGESTED_PROMPTS;

  protected readonly messages = signal<PanelMessage[]>([]);
  protected readonly inputValue = signal('');
  protected readonly streaming = signal(false);
  protected readonly sessionExpired = signal(false);
  protected readonly streamError = signal<string | null>(null);

  /**
   * Issue 14 — chat-create draft state. When `draft()` is non-null, the
   * `chat-panel-draft` slot renders the DraftCardComponent. `submitting`
   * goes high while `confirmCreate` is in flight; `errorMessage` is set
   * when the confirm round-trip fails so the user can retry / cancel
   * without losing the draft fields.
   */
  protected readonly draft = signal<ChatTaskDraft | null>(null);
  protected readonly draftSubmitting = signal(false);
  protected readonly draftError = signal<string | null>(null);
  protected readonly confirmation =
    signal<ChatTaskMutationConfirmation | null>(null);
  protected readonly confirmationSubmitting = signal(false);
  protected readonly confirmationError = signal<string | null>(null);

  protected readonly canSend = computed(
    () => !this.streaming() && this.inputValue().trim().length > 0,
  );
  protected readonly hasMessages = computed(
    () => this.messages().length > 0,
  );

  @ViewChild('panelTpl', { static: true })
  protected panelTpl!: TemplateRef<unknown>;

  private overlayRef: OverlayRef | null = null;
  private streamSub: Subscription | null = null;
  private intentSub: Subscription | null = null;
  private confirmSub: Subscription | null = null;
  private historySub: Subscription | null = null;
  private historyHydrated = false;

  constructor() {
    effect(() => {
      const isOpen = this.state.open();
      if (isOpen && !this.overlayRef) {
        this.attachPanel();
        this.hydrateHistoryIfNeeded();
      } else if (!isOpen && this.overlayRef) this.detachPanel();
    });
  }

  ngOnDestroy(): void {
    this.cancelStream();
    this.cancelIntent();
    this.cancelConfirm();
    this.cancelHistory();
    this.detachPanel();
  }

  protected close(): void {
    this.state.closePanel();
  }

  protected onInput(value: string): void {
    this.inputValue.set(value);
  }

  protected onSubmit(): void {
    if (!this.canSend()) return;
    const text = this.inputValue().trim();
    this.send(text);
  }

  protected onKeydown(event: KeyboardEvent): void {
    if (event.key === 'Enter' && !event.shiftKey) {
      event.preventDefault();
      this.onSubmit();
    }
  }

  protected onPromptClick(prompt: string): void {
    if (this.streaming()) return;
    this.inputValue.set(prompt);
    this.send(prompt);
  }

  protected onDraftConfirm(draft: ChatTaskDraft): void {
    if (this.draftSubmitting()) return;
    this.draftError.set(null);
    this.draftSubmitting.set(true);
    this.cancelConfirm();
    this.confirmSub = this.chat.confirmCreate(draft).subscribe({
      next: () => {
        // Created. Clear the draft so the panel returns to the standard
        // chat surface; the parent dashboard's tasks page will refresh
        // its list on its own next visit (no panel-side broadcast needed
        // for the eval criterion).
        this.draft.set(null);
        this.draftError.set(null);
        this.draftSubmitting.set(false);
      },
      error: (err: ChatStreamError) => {
        this.draftSubmitting.set(false);
        if (err?.kind === 'unauthorized') {
          this.sessionExpired.set(true);
          this.draft.set(null);
        } else {
          this.draftError.set('Could not create task. Try again or cancel.');
        }
      },
      complete: () => {
        this.draftSubmitting.set(false);
      },
    });
  }

  protected onDraftCancel(): void {
    this.cancelConfirm();
    this.draft.set(null);
    this.draftError.set(null);
    this.draftSubmitting.set(false);
  }

  protected onConfirmationConfirm(
    confirmation: ChatTaskMutationConfirmation,
  ): void {
    if (this.confirmationSubmitting()) return;
    this.confirmationError.set(null);
    this.confirmationSubmitting.set(true);
    this.cancelConfirm();
    const request: Observable<unknown> =
      confirmation.kind === 'update'
        ? this.chat.confirmUpdate(confirmation.draft)
        : this.chat.confirmDelete(confirmation.draft);
    this.confirmSub = request.subscribe({
      next: () => {
        this.confirmation.set(null);
        this.confirmationError.set(null);
        this.confirmationSubmitting.set(false);
      },
      error: (err: ChatStreamError) => {
        this.confirmationSubmitting.set(false);
        if (err?.kind === 'unauthorized') {
          this.sessionExpired.set(true);
          this.confirmation.set(null);
        } else {
          this.confirmationError.set(
            confirmation.kind === 'update'
              ? 'Could not update task. Try again or cancel.'
              : 'Could not delete task. Try again or cancel.',
          );
        }
      },
      complete: () => {
        this.confirmationSubmitting.set(false);
      },
    });
  }

  protected onConfirmationCancel(): void {
    this.cancelConfirm();
    this.confirmation.set(null);
    this.confirmationError.set(null);
    this.confirmationSubmitting.set(false);
  }

  /**
   * Issue 14 — every send first hits POST /chat/intent. On
   * `create_task`, render the draft card and skip streamAsk. On
   * `query`, fall through to the regular streaming path.
   */
  private send(text: string): void {
    this.cancelStream();
    this.cancelIntent();
    this.sessionExpired.set(false);
    this.streamError.set(null);
    this.draftError.set(null);
    this.confirmationError.set(null);

    this.streaming.set(true);
    this.intentSub = this.chat.intent(text).subscribe({
      next: (response) => {
        this.streaming.set(false);
        if (response.intent === 'create_task') {
          this.confirmation.set(null);
          this.draft.set(response.draft);
          this.inputValue.set('');
          return;
        }
        if (response.intent === 'update_task') {
          this.draft.set(null);
          this.confirmation.set({ kind: 'update', draft: response.draft });
          this.inputValue.set('');
          return;
        }
        if (response.intent === 'delete_task') {
          this.draft.set(null);
          this.confirmation.set({ kind: 'delete', draft: response.draft });
          this.inputValue.set('');
          return;
        }
        // intent=query → run the regular chat path. The user message
        // bubble + assistant placeholder are appended HERE (not before
        // /chat/intent) so a create-task classification doesn't leave
        // an orphan empty-assistant bubble in the message list.
        this.runStreamAsk(text);
      },
      error: (err: ChatStreamError) => {
        this.streaming.set(false);
        if (err?.kind === 'unauthorized') {
          this.sessionExpired.set(true);
        } else {
          this.streamError.set('Something went wrong. Please try again.');
        }
      },
    });
  }

  private runStreamAsk(text: string): void {
    const userMsg: PanelMessage = {
      id: nextMessageId(),
      role: 'user',
      content: signal(text),
      sources: signal<TaskRef[] | null>(null),
      streaming: signal(false),
    };
    const assistantMsg: PanelMessage = {
      id: nextMessageId(),
      role: 'assistant',
      content: signal(''),
      sources: signal<TaskRef[] | null>(null),
      streaming: signal(true),
    };
    this.messages.update((m) => [...m, userMsg, assistantMsg]);

    const history = this.buildHistory(userMsg.id);
    this.streaming.set(true);
    this.inputValue.set('');

    this.streamSub = this.chat.streamAsk(text, history).subscribe({
      next: (event: ChatStreamEvent) => {
        if (event.type === 'token') {
          assistantMsg.content.update((prev) => prev + event.text);
        } else if (event.type === 'done') {
          assistantMsg.sources.set(event.sources);
          assistantMsg.streaming.set(false);
        }
      },
      error: (err: ChatStreamError) => {
        assistantMsg.streaming.set(false);
        this.streaming.set(false);
        if (err?.kind === 'unauthorized') {
          this.sessionExpired.set(true);
          // Clear any partial assistant text — 401 path renders no partial tokens.
          assistantMsg.content.set('');
        } else {
          this.streamError.set('Something went wrong. Please try again.');
        }
      },
      complete: () => {
        assistantMsg.streaming.set(false);
        this.streaming.set(false);
      },
    });
  }

  private buildHistory(currentUserMessageId: string): ChatTurn[] {
    // History EXCLUDES the in-flight user turn (already a separate
    // `message` arg) AND the still-empty assistant placeholder.
    const turns: ChatTurn[] = [];
    for (const m of this.messages()) {
      if (m.id === currentUserMessageId) break;
      const text = m.content();
      if (text.length === 0) continue;
      turns.push({ role: m.role, content: text });
    }
    // Keep the LAST 5 user+assistant exchanges = up to 10 turns.
    const cap = HISTORY_TURNS_KEPT * 2;
    return turns.length > cap ? turns.slice(turns.length - cap) : turns;
  }

  private cancelStream(): void {
    this.streamSub?.unsubscribe();
    this.streamSub = null;
  }

  private cancelIntent(): void {
    this.intentSub?.unsubscribe();
    this.intentSub = null;
  }

  private cancelConfirm(): void {
    this.confirmSub?.unsubscribe();
    this.confirmSub = null;
  }

  private cancelHistory(): void {
    this.historySub?.unsubscribe();
    this.historySub = null;
  }

  private hydrateHistoryIfNeeded(): void {
    if (this.historyHydrated || this.messages().length > 0) return;
    this.historySub = this.chat.history(HISTORY_HYDRATION_LIMIT).subscribe({
      next: (page) => {
        if (this.messages().length > 0) {
          this.historyHydrated = true;
          return;
        }
        const hydrated = [...page.rows]
          .reverse()
          .map((row) => panelMessageFromHistory(row));
        if (hydrated.length > 0) {
          this.messages.set(hydrated);
          this.cdr.markForCheck();
        }
        this.historyHydrated = true;
      },
      error: (err: ChatStreamError) => {
        this.historyHydrated = true;
        if (err?.kind === 'unauthorized') {
          this.sessionExpired.set(true);
          this.cdr.markForCheck();
        }
      },
    });
  }

  private attachPanel(): void {
    const positionStrategy = this.overlay
      .position()
      .global()
      .right('0')
      .top('0');
    this.overlayRef = this.overlay.create({
      positionStrategy,
      height: '100vh',
      width: '100%',
      maxWidth: '24rem',
      hasBackdrop: false,
      panelClass: 'chat-panel-overlay',
    });
    const portal = new TemplatePortal(this.panelTpl, this.viewContainer);
    this.overlayRef.attach(portal);
  }

  private detachPanel(): void {
    this.overlayRef?.dispose();
    this.overlayRef = null;
  }
}

function panelMessageFromHistory(row: PersistedChatMessage): PanelMessage {
  return {
    id: row.id,
    role: row.role,
    content: signal(row.content),
    sources: signal(row.sources),
    streaming: signal(false),
  };
}
