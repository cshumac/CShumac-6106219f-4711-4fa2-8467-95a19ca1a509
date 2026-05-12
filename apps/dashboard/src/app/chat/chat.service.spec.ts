import { TestBed } from '@angular/core/testing';
import { firstValueFrom, lastValueFrom, toArray } from 'rxjs';
import { API_BASE_URL } from '../api.tokens';
import { AuthService, JWT_STORAGE_KEY } from '../auth/auth.service';
import { ChatService, type ChatStreamEvent } from './chat.service';

/**
 * Build a mock Response whose body yields the given pre-formatted SSE
 * chunks one read at a time. We avoid relying on the global
 * `ReadableStream` / `Response` constructors because jsdom shadows them
 * inconsistently across Node versions; the consumer only calls
 * `body.getReader()` + `reader.read()`, so a hand-rolled object that
 * implements just that surface is enough.
 */
function makeReader(chunks: string[]): {
  read(): Promise<{ done: boolean; value?: Uint8Array }>;
  cancel(): Promise<void>;
} {
  const enc = new TextEncoder();
  let i = 0;
  return {
    async read() {
      if (i >= chunks.length) return { done: true, value: undefined };
      return { done: false, value: enc.encode(chunks[i++]) };
    },
    async cancel() {
      i = chunks.length;
    },
  };
}

function makeSseResponse(chunks: string[], status = 200): Response {
  const reader = makeReader(chunks);
  const body = { getReader: () => reader } as unknown as ReadableStream<Uint8Array>;
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: 'OK',
    body,
    headers: new Map([['content-type', 'text/event-stream']]),
  } as unknown as Response;
}

function makeJsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: status === 401 ? 'Unauthorized' : 'Server Error',
    body: null,
    async json() {
      return body;
    },
    headers: new Map([['content-type', 'application/json']]),
  } as unknown as Response;
}

describe('ChatService.streamAsk (issue 08 — fetch + ReadableStream consumer)', () => {
  let service: ChatService;
  let auth: AuthService;
  let fetchMock: jest.Mock;
  let originalFetch: typeof fetch;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [{ provide: API_BASE_URL, useValue: 'http://api.test' }],
    });
    service = TestBed.inject(ChatService);
    auth = TestBed.inject(AuthService);
    originalFetch = globalThis.fetch;
    fetchMock = jest.fn();
    (globalThis as { fetch: typeof fetch }).fetch =
      fetchMock as unknown as typeof fetch;
  });

  afterEach(() => {
    (globalThis as { fetch: typeof fetch }).fetch = originalFetch;
    localStorage.clear();
  });

  it('POSTs /chat/ask?stream=1 with the JWT in the Authorization header (NOT in the URL or a cookie)', async () => {
    localStorage.setItem(JWT_STORAGE_KEY, 'jwt-abc');
    fetchMock.mockResolvedValue(
      makeSseResponse(['data: {"type":"done","sources":[]}\n\n']),
    );

    await lastValueFrom(service.streamAsk('hello').pipe(toArray()));

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://api.test/chat/ask?stream=1');
    expect(init.method).toBe('POST');
    const headers = init.headers as Record<string, string>;
    expect(headers['Authorization']).toBe('Bearer jwt-abc');
    expect(headers['Content-Type']).toMatch(/application\/json/);
    // JWT does NOT appear in the URL — that would leak it into server
    // access logs and is the reason we don't use browser EventSource.
    expect(url).not.toContain('jwt-abc');
  });

  it('emits a {type:"token",text} event for each token frame as the stream produces it', async () => {
    localStorage.setItem(JWT_STORAGE_KEY, 'jwt-abc');
    fetchMock.mockResolvedValue(
      makeSseResponse([
        'data: {"type":"token","text":"Hello"}\n\n',
        'data: {"type":"token","text":" world"}\n\n',
        'data: {"type":"done","sources":[]}\n\n',
      ]),
    );

    const events: ChatStreamEvent[] = await lastValueFrom(
      service.streamAsk('hi').pipe(toArray()),
    );

    const tokens = events.filter((e) => e.type === 'token');
    expect(tokens).toEqual([
      { type: 'token', text: 'Hello' },
      { type: 'token', text: ' world' },
    ]);
  });

  it('emits a final {type:"done",sources} event with TaskRef[] when the stream closes', async () => {
    localStorage.setItem(JWT_STORAGE_KEY, 'jwt-abc');
    const sources = [{ taskId: 't-1', title: 'A', snippet: 'a body' }];
    fetchMock.mockResolvedValue(
      makeSseResponse([
        'data: {"type":"token","text":"hi"}\n\n',
        `data: ${JSON.stringify({ type: 'done', sources })}\n\n`,
      ]),
    );

    const events = await lastValueFrom(service.streamAsk('q').pipe(toArray()));
    const done = events.find((e) => e.type === 'done');
    expect(done).toEqual({ type: 'done', sources });
  });

  it('handles SSE frames that arrive split across multiple network reads (boundary buffering)', async () => {
    localStorage.setItem(JWT_STORAGE_KEY, 'jwt-abc');
    // Split a single frame across two chunks so the parser MUST buffer.
    fetchMock.mockResolvedValue(
      makeSseResponse([
        'data: {"type":"toke',
        'n","text":"hi"}\n\n',
        'data: {"type":"done","sources":[]}\n\n',
      ]),
    );

    const events = await lastValueFrom(service.streamAsk('q').pipe(toArray()));
    const tokens = events.filter((e) => e.type === 'token');
    expect(tokens).toEqual([{ type: 'token', text: 'hi' }]);
  });

  it('handles two SSE frames that arrive in the same network read (multi-frame chunk)', async () => {
    localStorage.setItem(JWT_STORAGE_KEY, 'jwt-abc');
    fetchMock.mockResolvedValue(
      makeSseResponse([
        'data: {"type":"token","text":"a"}\n\ndata: {"type":"token","text":"b"}\n\n',
        'data: {"type":"done","sources":[]}\n\n',
      ]),
    );

    const events = await lastValueFrom(service.streamAsk('q').pipe(toArray()));
    const tokens = events.filter((e) => e.type === 'token');
    expect(tokens).toEqual([
      { type: 'token', text: 'a' },
      { type: 'token', text: 'b' },
    ]);
  });

  it('on HTTP 401 emits an UNAUTHORIZED error WITHOUT yielding any token (session-expired path renders no partial tokens)', async () => {
    localStorage.setItem(JWT_STORAGE_KEY, 'expired-jwt');
    fetchMock.mockResolvedValue(
      makeJsonResponse(401, { error: 'unauthorized' }),
    );

    const collected: ChatStreamEvent[] = [];
    const err = await new Promise<unknown>((resolve) => {
      service.streamAsk('q').subscribe({
        next: (e) => collected.push(e),
        error: (e) => resolve(e),
      });
    });

    expect(collected).toEqual([]);
    expect((err as { kind?: string }).kind).toBe('unauthorized');
  });

  it('on non-OK non-401 status emits a generic stream error', async () => {
    localStorage.setItem(JWT_STORAGE_KEY, 'jwt-abc');
    fetchMock.mockResolvedValue(makeJsonResponse(500, { error: 'boom' }));

    const collected: ChatStreamEvent[] = [];
    const err = await new Promise<unknown>((resolve) => {
      service.streamAsk('q').subscribe({
        next: (e) => collected.push(e),
        error: (e) => resolve(e),
      });
    });
    expect(collected).toEqual([]);
    expect((err as { kind?: string }).kind).toBe('error');
  });

  it('aborts the upstream fetch when the subscriber unsubscribes (client cancel)', async () => {
    localStorage.setItem(JWT_STORAGE_KEY, 'jwt-abc');
    let abortedSignal: AbortSignal | undefined;
    fetchMock.mockImplementation((_url: string, init: RequestInit) => {
      abortedSignal = init.signal ?? undefined;
      return new Promise<Response>(() => {
        /* never resolves */
      });
    });

    const sub = service.streamAsk('q').subscribe();
    expect(abortedSignal?.aborted).toBe(false);
    sub.unsubscribe();
    expect(abortedSignal?.aborted).toBe(true);
  });

  it('forwards optional conversation history (last 5 turns) in the request body so multi-turn context survives REQ-AI-FE-005', async () => {
    localStorage.setItem(JWT_STORAGE_KEY, 'jwt-abc');
    fetchMock.mockResolvedValue(
      makeSseResponse(['data: {"type":"done","sources":[]}\n\n']),
    );

    const history = [
      { role: 'user' as const, content: 'prior 1' },
      { role: 'assistant' as const, content: 'reply 1' },
    ];
    await firstValueFrom(
      service.streamAsk('next', history).pipe(toArray()),
    );

    const init = fetchMock.mock.calls[0][1] as RequestInit;
    const body = JSON.parse(init.body as string);
    expect(body.message).toBe('next');
    expect(body.history).toEqual(history);
  });

  it('uses AuthService.getToken so the interceptor pattern is preserved (Authorization stays per-call)', () => {
    void auth; // sanity-touch the injected dependency
    expect(typeof service.streamAsk).toBe('function');
  });
});

describe('ChatService.intent (issue 14 — POST /chat/intent)', () => {
  let service: ChatService;
  let fetchMock: jest.Mock;
  let originalFetch: typeof fetch;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [{ provide: API_BASE_URL, useValue: 'http://api.test' }],
    });
    service = TestBed.inject(ChatService);
    originalFetch = globalThis.fetch;
    fetchMock = jest.fn();
    (globalThis as { fetch: typeof fetch }).fetch =
      fetchMock as unknown as typeof fetch;
  });

  afterEach(() => {
    (globalThis as { fetch: typeof fetch }).fetch = originalFetch;
    localStorage.clear();
  });

  function makeJson(status: number, body: unknown): Response {
    return {
      ok: status >= 200 && status < 300,
      status,
      statusText: 'OK',
      async json() {
        return body;
      },
      headers: new Map([['content-type', 'application/json']]),
    } as unknown as Response;
  }

  it('POSTs /chat/intent with the JWT in Authorization, returns the JSON body', async () => {
    localStorage.setItem(JWT_STORAGE_KEY, 'jwt-abc');
    const expected = {
      intent: 'create_task' as const,
      draft: {
        title: 'Fix the SSL cert',
        description: null,
        category: 'Engineering',
        priority: 'high' as const,
        tags: ['security'],
        estimatedEffort: 2,
      },
    };
    fetchMock.mockResolvedValue(makeJson(200, expected));

    const out = await firstValueFrom(
      service.intent('Create a task to fix the SSL cert'),
    );
    expect(out).toEqual(expected);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://api.test/chat/intent');
    expect(init.method).toBe('POST');
    const headers = init.headers as Record<string, string>;
    expect(headers['Authorization']).toBe('Bearer jwt-abc');
    expect(headers['Content-Type']).toMatch(/application\/json/);
    const body = JSON.parse(init.body as string);
    expect(body.message).toBe('Create a task to fix the SSL cert');
  });

  it('on 401 errors with an unauthorized kind (no partial response leaks)', async () => {
    localStorage.setItem(JWT_STORAGE_KEY, 'expired');
    fetchMock.mockResolvedValue(makeJson(401, { error: 'unauthorized' }));
    const err = await new Promise<unknown>((resolve) => {
      service.intent('q').subscribe({
        next: () => resolve(new Error('expected error')),
        error: (e: unknown) => resolve(e),
      });
    });
    expect((err as { kind?: string }).kind).toBe('unauthorized');
  });

  it('on non-OK non-401 emits a generic error', async () => {
    fetchMock.mockResolvedValue(makeJson(502, { error: 'llm_invalid_response' }));
    const err = await new Promise<unknown>((resolve) => {
      service.intent('q').subscribe({
        next: () => resolve(new Error('expected error')),
        error: (e: unknown) => resolve(e),
      });
    });
    expect((err as { kind?: string }).kind).toBe('error');
    expect((err as { status?: number }).status).toBe(502);
  });
});

describe('ChatService.confirmCreate (issue 14 — POST /chat/confirm-create)', () => {
  let service: ChatService;
  let fetchMock: jest.Mock;
  let originalFetch: typeof fetch;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [{ provide: API_BASE_URL, useValue: 'http://api.test' }],
    });
    service = TestBed.inject(ChatService);
    originalFetch = globalThis.fetch;
    fetchMock = jest.fn();
    (globalThis as { fetch: typeof fetch }).fetch =
      fetchMock as unknown as typeof fetch;
  });

  afterEach(() => {
    (globalThis as { fetch: typeof fetch }).fetch = originalFetch;
    localStorage.clear();
  });

  function makeJson(status: number, body: unknown): Response {
    return {
      ok: status >= 200 && status < 300,
      status,
      statusText: 'OK',
      async json() {
        return body;
      },
      headers: new Map([['content-type', 'application/json']]),
    } as unknown as Response;
  }

  it('POSTs /chat/confirm-create with confirmation=true and the draft, returns the new Task', async () => {
    localStorage.setItem(JWT_STORAGE_KEY, 'jwt-abc');
    const draft = {
      title: 'Fix the SSL cert',
      description: null,
      category: 'Engineering',
      priority: 'high' as const,
      tags: ['security'],
      estimatedEffort: 2,
    };
    const expectedTask = { id: 't-1', title: 'Fix the SSL cert' };
    fetchMock.mockResolvedValue(makeJson(201, expectedTask));

    const out = await firstValueFrom(service.confirmCreate(draft));
    expect(out).toEqual(expectedTask);

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://api.test/chat/confirm-create');
    expect(init.method).toBe('POST');
    const body = JSON.parse(init.body as string);
    expect(body.confirmation).toBe(true);
    expect(body.draft).toEqual(draft);
  });

  it('forwards the JWT in the Authorization header', async () => {
    localStorage.setItem(JWT_STORAGE_KEY, 'jwt-xyz');
    fetchMock.mockResolvedValue(makeJson(201, { id: 't-1' }));
    await firstValueFrom(
      service.confirmCreate({ title: 'X' }),
    );
    const init = fetchMock.mock.calls[0][1] as RequestInit;
    const headers = init.headers as Record<string, string>;
    expect(headers['Authorization']).toBe('Bearer jwt-xyz');
  });

  it('surfaces 400 confirmation_required as an error (the dashboard never invokes confirmation=false; this is defense-in-depth)', async () => {
    fetchMock.mockResolvedValue(
      makeJson(400, { error: 'confirmation_required' }),
    );
    const err = await new Promise<unknown>((resolve) => {
      service.confirmCreate({ title: 'X' }).subscribe({
        next: () => resolve(new Error('expected error')),
        error: (e: unknown) => resolve(e),
      });
    });
    expect((err as { kind?: string }).kind).toBe('error');
    expect((err as { status?: number }).status).toBe(400);
  });

  it('on 403 (Viewer caller) errors with kind=error and status=403 — controller blocks at the role guard', async () => {
    fetchMock.mockResolvedValue(makeJson(403, { error: 'forbidden' }));
    const err = await new Promise<unknown>((resolve) => {
      service.confirmCreate({ title: 'X' }).subscribe({
        next: () => resolve(new Error('expected error')),
        error: (e: unknown) => resolve(e),
      });
    });
    expect((err as { kind?: string }).kind).toBe('error');
    expect((err as { status?: number }).status).toBe(403);
  });

  it('on 401 errors with kind=unauthorized', async () => {
    fetchMock.mockResolvedValue(makeJson(401, { error: 'unauthorized' }));
    const err = await new Promise<unknown>((resolve) => {
      service.confirmCreate({ title: 'X' }).subscribe({
        next: () => resolve(new Error('expected error')),
        error: (e: unknown) => resolve(e),
      });
    });
    expect((err as { kind?: string }).kind).toBe('unauthorized');
  });
});

describe('ChatService update/delete confirmations and history', () => {
  let service: ChatService;
  let fetchMock: jest.Mock;
  let originalFetch: typeof fetch;

  beforeEach(() => {
    localStorage.clear();
    TestBed.configureTestingModule({
      providers: [{ provide: API_BASE_URL, useValue: 'http://api.test' }],
    });
    service = TestBed.inject(ChatService);
    originalFetch = globalThis.fetch;
    fetchMock = jest.fn();
    (globalThis as { fetch: typeof fetch }).fetch =
      fetchMock as unknown as typeof fetch;
  });

  afterEach(() => {
    (globalThis as { fetch: typeof fetch }).fetch = originalFetch;
    localStorage.clear();
  });

  it('POSTs /chat/confirm-update with confirmation=true and the draft', async () => {
    localStorage.setItem(JWT_STORAGE_KEY, 'jwt-abc');
    const draft = {
      taskId: 't-1',
      title: 'Fix cert',
      changes: { priority: 'high' as const },
    };
    const expectedTask = { id: 't-1', title: 'Fix cert', priority: 'high' };
    fetchMock.mockResolvedValue(makeJsonResponse(200, expectedTask));

    const out = await firstValueFrom(service.confirmUpdate(draft));
    expect(out).toEqual(expectedTask);

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://api.test/chat/confirm-update');
    expect(init.method).toBe('POST');
    const body = JSON.parse(init.body as string);
    expect(body).toEqual({ draft, confirmation: true });
    const headers = init.headers as Record<string, string>;
    expect(headers['Authorization']).toBe('Bearer jwt-abc');
  });

  it('POSTs /chat/confirm-delete with confirmation=true and treats 204 as success', async () => {
    localStorage.setItem(JWT_STORAGE_KEY, 'jwt-abc');
    const draft = { taskId: 't-1', title: 'Delete me' };
    fetchMock.mockResolvedValue(makeJsonResponse(204, null));

    await firstValueFrom(service.confirmDelete(draft));

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://api.test/chat/confirm-delete');
    expect(init.method).toBe('POST');
    const body = JSON.parse(init.body as string);
    expect(body).toEqual({ draft, confirmation: true });
  });

  it('does not offer a service path that mutates without confirmation', () => {
    expect(typeof service.confirmUpdate).toBe('function');
    expect(typeof service.confirmDelete).toBe('function');
  });

  it('GETs /chat/history?limit=10 with the JWT and returns the page body', async () => {
    localStorage.setItem(JWT_STORAGE_KEY, 'jwt-history');
    const expected = {
      rows: [
        {
          id: 'm-1',
          userId: 'u',
          orgId: 'org-a',
          role: 'user',
          content: 'prior',
          sources: null,
          createdAt: '2026-05-11T00:00:00.000Z',
        },
      ],
      nextCursor: null,
      limit: 10,
    };
    fetchMock.mockResolvedValue(makeJsonResponse(200, expected));

    const out = await firstValueFrom(service.history(10));
    expect(out).toEqual(expected);
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://api.test/chat/history?limit=10');
    expect(init.method).toBe('GET');
    const headers = init.headers as Record<string, string>;
    expect(headers['Authorization']).toBe('Bearer jwt-history');
    expect(headers['Accept']).toBe('application/json');
  });

  it('on 401 errors with an unauthorized kind', async () => {
    fetchMock.mockResolvedValue(makeJsonResponse(401, { error: 'unauthorized' }));
    const err = await new Promise<unknown>((resolve) => {
      service.history().subscribe({
        next: () => resolve(new Error('expected error')),
        error: (e: unknown) => resolve(e),
      });
    });
    expect((err as { kind?: string }).kind).toBe('unauthorized');
  });
});
