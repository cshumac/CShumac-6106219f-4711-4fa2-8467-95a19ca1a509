import { Injectable, inject } from '@angular/core';
import type {
  ChatHistoryPage,
  ChatIntentResponse,
  ChatTaskDraft,
  Task,
  TaskRef,
} from '@turbo-vets-init/data';
import { Observable } from 'rxjs';
import { API_BASE_URL } from '../api.tokens';
import { AuthService } from '../auth/auth.service';
import type {
  ChatDeleteTaskDraft,
  ChatUpdateTaskDraft,
} from './task-confirmation-card.component';

/**
 * One server-sent frame the dashboard understands. Mirrors the SSE
 * frames written by `apps/api/chat/chat.controller.ts`. Anything else
 * (heartbeats, comment lines) is ignored by the parser.
 */
export type ChatStreamEvent =
  | { type: 'token'; text: string }
  | { type: 'done'; sources: TaskRef[] };

/** Conversation turn shape sent back to the server for last-5 context. */
export interface ChatTurn {
  role: 'user' | 'assistant';
  content: string;
}

export type DashboardChatIntentResponse =
  | ChatIntentResponse
  | { intent: 'update_task'; draft: ChatUpdateTaskDraft }
  | { intent: 'delete_task'; draft: ChatDeleteTaskDraft };

export type ChatStreamErrorKind = 'unauthorized' | 'error' | 'network';
export interface ChatStreamError {
  kind: ChatStreamErrorKind;
  status?: number;
  cause?: unknown;
}

const SSE_FRAME_DELIMITER = '\n\n';

/**
 * Streaming chat client (issue 08). Uses `fetch()` + a manual
 * `ReadableStream` reader rather than the browser `EventSource` API,
 * because EventSource cannot send a custom `Authorization: Bearer ...`
 * header — and putting the JWT into the URL would leak it into server
 * access logs. The wire format is still SSE (`text/event-stream`,
 * `data: <json>\n\n`), so the server can be consumed by other SSE
 * clients if needed; only the consumer is fetch-based here.
 */
@Injectable({ providedIn: 'root' })
export class ChatService {
  private readonly auth = inject(AuthService);
  private readonly base = inject(API_BASE_URL);

  /**
   * Stream a chat turn. Emits one `ChatStreamEvent` per SSE frame,
   * completes on stream close, errors with a `ChatStreamError` on 401 /
   * non-OK / network failure. Unsubscribing aborts the upstream fetch
   * via `AbortController` — no run-up of tokens after the panel closes.
   */
  streamAsk(
    message: string,
    history?: ChatTurn[],
  ): Observable<ChatStreamEvent> {
    return new Observable<ChatStreamEvent>((subscriber) => {
      const controller = new AbortController();

      const run = async (): Promise<void> => {
        const token = this.auth.getToken();
        let response: Response;
        try {
          response = await fetch(
            `${this.base}/chat/ask?stream=1`,
            {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                Accept: 'text/event-stream',
                ...(token ? { Authorization: `Bearer ${token}` } : {}),
              },
              body: JSON.stringify(history ? { message, history } : { message }),
              signal: controller.signal,
            },
          );
        } catch (cause) {
          if (controller.signal.aborted) {
            subscriber.complete();
            return;
          }
          subscriber.error({ kind: 'network', cause } as ChatStreamError);
          return;
        }

        if (response.status === 401) {
          subscriber.error({
            kind: 'unauthorized',
            status: 401,
          } as ChatStreamError);
          return;
        }
        if (!response.ok || !response.body) {
          subscriber.error({
            kind: 'error',
            status: response.status,
          } as ChatStreamError);
          return;
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';

        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (done) break;
            buffer += decoder.decode(value, { stream: true });
            for (
              let idx = buffer.indexOf(SSE_FRAME_DELIMITER);
              idx >= 0;
              idx = buffer.indexOf(SSE_FRAME_DELIMITER)
            ) {
              const frame = buffer.slice(0, idx);
              buffer = buffer.slice(idx + SSE_FRAME_DELIMITER.length);
              const parsed = parseSseFrame(frame);
              if (parsed) subscriber.next(parsed);
            }
          }
          // flush any remaining decoder bytes — last frame might be terminated
          // by EOF rather than a trailing blank line on poor proxies.
          buffer += decoder.decode();
          const tail = buffer.trim();
          if (tail.length > 0) {
            const parsed = parseSseFrame(tail);
            if (parsed) subscriber.next(parsed);
          }
          subscriber.complete();
        } catch (cause) {
          if (controller.signal.aborted) {
            subscriber.complete();
            return;
          }
          subscriber.error({ kind: 'network', cause } as ChatStreamError);
        }
      };

      void run();

      return () => controller.abort();
    });
  }

  /**
   * Issue 14 — classify a single user message via `POST /chat/intent`.
   * Returns `{intent: 'create_task', draft}` or `{intent: 'query'}`. The
   * dashboard chat panel routes the response: a `create_task` intent
   * surfaces the DraftCard for confirmation; a `query` intent falls
   * through to `streamAsk` for the regular RAG answer.
   *
   * Fetch-based for the same JWT-in-Authorization reason as `streamAsk`.
   */
  intent(message: string): Observable<DashboardChatIntentResponse> {
    return this.postJson<DashboardChatIntentResponse>('/chat/intent', { message });
  }

  /**
   * Issue 14 — confirm a chat-extracted draft via
   * `POST /chat/confirm-create`. The server is the security boundary:
   * `confirmation: true` is hard-coded here (the dashboard never offers
   * a "submit without confirming" path), but a tampered client could
   * always strip it; the controller's strict-equality check rejects
   * anything other than `true`.
   *
   * Returns the persisted Task on success.
   */
  confirmCreate(draft: ChatTaskDraft): Observable<Task> {
    return this.postJson<Task>('/chat/confirm-create', {
      draft,
      confirmation: true,
    });
  }

  confirmUpdate(draft: ChatUpdateTaskDraft): Observable<Task> {
    return this.postJson<Task>('/chat/confirm-update', {
      draft,
      confirmation: true,
    });
  }

  confirmDelete(draft: ChatDeleteTaskDraft): Observable<void> {
    return this.postJson<void>(
      '/chat/confirm-delete',
      {
        draft,
        confirmation: true,
      },
      false,
    );
  }

  /**
   * Hydrate persisted chat history for demo memory. Server returns
   * newest-first; the panel decides display/history ordering.
   */
  history(limit = 10): Observable<ChatHistoryPage> {
    return this.getJson<ChatHistoryPage>(`/chat/history?limit=${limit}`);
  }

  private getJson<T>(path: string): Observable<T> {
    return new Observable<T>((subscriber) => {
      const controller = new AbortController();
      const run = async (): Promise<void> => {
        const token = this.auth.getToken();
        let response: Response;
        try {
          response = await fetch(`${this.base}${path}`, {
            method: 'GET',
            headers: {
              Accept: 'application/json',
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            signal: controller.signal,
          });
        } catch (cause) {
          if (controller.signal.aborted) {
            subscriber.complete();
            return;
          }
          subscriber.error({ kind: 'network', cause } as ChatStreamError);
          return;
        }

        if (response.status === 401) {
          subscriber.error({
            kind: 'unauthorized',
            status: 401,
          } as ChatStreamError);
          return;
        }
        if (!response.ok) {
          subscriber.error({
            kind: 'error',
            status: response.status,
          } as ChatStreamError);
          return;
        }

        try {
          subscriber.next((await response.json()) as T);
          subscriber.complete();
        } catch (cause) {
          subscriber.error({ kind: 'network', cause } as ChatStreamError);
        }
      };
      void run();
      return () => controller.abort();
    });
  }

  private postJson<T>(
    path: string,
    body: unknown,
    parseResponse = true,
  ): Observable<T> {
    return new Observable<T>((subscriber) => {
      const controller = new AbortController();
      const run = async (): Promise<void> => {
        const token = this.auth.getToken();
        let response: Response;
        try {
          response = await fetch(`${this.base}${path}`, {
            method: 'POST',
            headers: {
              'Content-Type': 'application/json',
              Accept: 'application/json',
              ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: JSON.stringify(body),
            signal: controller.signal,
          });
        } catch (cause) {
          if (controller.signal.aborted) {
            subscriber.complete();
            return;
          }
          subscriber.error({ kind: 'network', cause } as ChatStreamError);
          return;
        }

        if (response.status === 401) {
          subscriber.error({
            kind: 'unauthorized',
            status: 401,
          } as ChatStreamError);
          return;
        }
        if (!response.ok) {
          subscriber.error({
            kind: 'error',
            status: response.status,
          } as ChatStreamError);
          return;
        }

        if (!parseResponse || response.status === 204) {
          subscriber.next(undefined as T);
          subscriber.complete();
          return;
        }

        let parsed: T;
        try {
          parsed = (await response.json()) as T;
        } catch (cause) {
          subscriber.error({ kind: 'network', cause } as ChatStreamError);
          return;
        }
        subscriber.next(parsed);
        subscriber.complete();
      };
      void run();
      return () => controller.abort();
    });
  }
}

/**
 * Parse one SSE frame into a `ChatStreamEvent`. Returns null for frames
 * that are blank, comment-only, or carry non-conforming JSON. The server
 * only emits `data:`-prefixed lines today, but tolerating other SSE
 * field names (`event:`, `id:`, `retry:`) keeps the consumer safe if the
 * server adds them later.
 */
function parseSseFrame(frame: string): ChatStreamEvent | null {
  const lines = frame.split('\n');
  const dataLines: string[] = [];
  for (const line of lines) {
    if (line.startsWith('data:')) {
      dataLines.push(line.slice('data:'.length).trimStart());
    }
  }
  if (dataLines.length === 0) return null;
  const json = dataLines.join('\n');
  try {
    const parsed = JSON.parse(json) as { type?: string };
    if (parsed.type === 'token' || parsed.type === 'done') {
      return parsed as ChatStreamEvent;
    }
    return null;
  } catch {
    return null;
  }
}
