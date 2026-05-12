import 'reflect-metadata';
import {
  BadGatewayException,
  BadRequestException,
  PayloadTooLargeException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { CHAT_INPUT_MAX_LENGTH } from '@turbo-vets-init/ai';
import { ROLES_KEY } from '@turbo-vets-init/auth';
import type {
  AuthenticatedUser,
  ChatAskRequest,
  ChatAskResponse,
  ChatHistoryPage,
  ChatHistoryQuery,
  ChatIntentRequest,
  ChatIntentResponse,
  ChatTaskDraft,
  ConfirmCreateTaskRequest,
  ConfirmDeleteTaskRequest,
  ConfirmUpdateTaskRequest,
  Task as TaskRow,
  TaskRef,
} from '@turbo-vets-init/data';
import { z } from 'zod';
import { ChatIntentService } from './chat-intent.service';
import { ChatThrottlerGuard } from './chat-throttler.guard';
import { ChatController } from './chat.controller';
import { ChatService } from './chat.service';

const ADMIN: AuthenticatedUser = {
  userId: 'u-admin-a',
  email: 'admin@a.org',
  role: 'Admin',
  orgId: 'org-a',
};

const NO_INPUT_INJECTION = { inputInjectionPatternHit: false };

interface FakeRes {
  headers: Record<string, string>;
  setHeader: jest.Mock;
  flushHeaders: jest.Mock;
  status: jest.Mock;
  json: jest.Mock;
  write: jest.Mock;
  end: jest.Mock;
  on: jest.Mock;
  writableEnded: boolean;
  body: ChatAskResponse | null;
  writes: string[];
}

function makeFakeRes(): FakeRes {
  const res: Partial<FakeRes> = { headers: {}, writes: [], body: null };
  res.setHeader = jest.fn((k: string, v: string) => {
    (res.headers as Record<string, string>)[k.toLowerCase()] = v;
    return res;
  });
  res.flushHeaders = jest.fn();
  res.status = jest.fn(() => res as FakeRes);
  res.json = jest.fn((b: ChatAskResponse) => {
    res.body = b;
    res.writableEnded = true;
    return res;
  });
  res.write = jest.fn((chunk: string) => {
    (res.writes as string[]).push(chunk);
    return true;
  });
  res.end = jest.fn(() => {
    res.writableEnded = true;
    return res;
  });
  res.on = jest.fn();
  res.writableEnded = false;
  return res as FakeRes;
}

interface FakeReq {
  user: AuthenticatedUser;
  on: jest.Mock;
  closeListeners: Array<() => void>;
}

function makeFakeReq(user: AuthenticatedUser): FakeReq {
  const closeListeners: Array<() => void> = [];
  return {
    user,
    closeListeners,
    on: jest.fn((event: string, cb: () => void) => {
      if (event === 'close') closeListeners.push(cb);
    }),
  };
}

async function* yieldEvents(events: unknown[]): AsyncIterable<unknown> {
  for (const ev of events) yield ev;
}

function rolesOn(method: keyof ChatController): unknown {
  const proto = ChatController.prototype as unknown as Record<
    string,
    () => unknown
  >;
  return Reflect.getMetadata(ROLES_KEY, proto[method as string]);
}

describe('ChatController (unit)', () => {
  let controller: ChatController;
  let service: {
    ask: jest.Mock;
    history: jest.Mock;
    streamAsk: jest.Mock;
  };
  let intentService: {
    classify: jest.Mock;
    confirmCreate: jest.Mock;
    confirmUpdate: jest.Mock;
    confirmDelete: jest.Mock;
  };

  beforeEach(async () => {
    service = {
      ask: jest.fn(),
      history: jest.fn(),
      streamAsk: jest.fn(),
    };
    intentService = {
      classify: jest.fn(),
      confirmCreate: jest.fn(),
      confirmUpdate: jest.fn(),
      confirmDelete: jest.fn(),
    };
    const moduleRef = await Test.createTestingModule({
      controllers: [ChatController],
      providers: [
        { provide: ChatService, useValue: service },
        { provide: ChatIntentService, useValue: intentService },
      ],
    })
      // The ChatThrottlerGuard depends on the @nestjs/throttler module's
      // providers. The controller unit test does not exercise rate
      // limiting (covered separately by ChatThrottlerGuard.spec.ts and
      // the adversarial integration spec) so we override the guard with
      // an always-allow stub instead of booting ThrottlerModule.
      .overrideGuard(ChatThrottlerGuard)
      .useValue({ canActivate: () => true })
      .compile();
    controller = moduleRef.get(ChatController);
  });

  describe('POST /chat/ask (JSON path)', () => {
    it('delegates to ChatService.ask(user, body.message) and writes the JSON envelope to res', async () => {
      const expected: ChatAskResponse = {
        answer: 'Stub answer',
        sources: [{ taskId: 't-1', title: 'A', snippet: 'b' }],
      };
      service.ask.mockResolvedValue(expected);
      const body = { message: 'hi' } as ChatAskRequest;
      const req = makeFakeReq(ADMIN);
      const res = makeFakeRes();
      await controller.ask(req as never, body, res as never, undefined);
      expect(service.ask).toHaveBeenCalledWith(
        ADMIN,
        'hi',
        undefined,
        NO_INPUT_INJECTION,
      );
      expect(res.json).toHaveBeenCalledWith(expected);
      expect(res.body).toBe(expected);
    });

    it('does NOT route through streamAsk when stream query is missing', async () => {
      service.ask.mockResolvedValue({ answer: '', sources: [] });
      const req = makeFakeReq(ADMIN);
      const res = makeFakeRes();
      await controller.ask(
        req as never,
        { message: 'hi' } as ChatAskRequest,
        res as never,
        undefined,
      );
      expect(service.streamAsk).not.toHaveBeenCalled();
    });

    it('forwards body.history to ChatService.ask (REC2-08 #2)', async () => {
      service.ask.mockResolvedValue({ answer: '', sources: [] });
      const history = [
        { role: 'user' as const, content: 'prior u' },
        { role: 'assistant' as const, content: 'prior a' },
      ];
      const req = makeFakeReq(ADMIN);
      const res = makeFakeRes();
      await controller.ask(
        req as never,
        { message: 'hi', history } as ChatAskRequest,
        res as never,
        undefined,
      );
      expect(service.ask).toHaveBeenCalledWith(
        ADMIN,
        'hi',
        history,
        NO_INPUT_INJECTION,
      );
    });
  });

  describe('POST /chat/ask?stream=1 (SSE path)', () => {
    it('sets Content-Type: text/event-stream and writes per-frame data: <json>\\n\\n events', async () => {
      const sources: TaskRef[] = [
        { taskId: 't-1', title: 'A', snippet: 'a body' },
      ];
      service.streamAsk.mockReturnValue(
        yieldEvents([
          { type: 'token', text: 'Hello' },
          { type: 'token', text: ' world' },
          { type: 'done', sources },
        ]),
      );
      const req = makeFakeReq(ADMIN);
      const res = makeFakeRes();
      await controller.ask(
        req as never,
        { message: 'hi' } as ChatAskRequest,
        res as never,
        '1',
      );
      expect(service.streamAsk).toHaveBeenCalledWith(
        ADMIN,
        'hi',
        undefined,
        expect.any(AbortSignal),
        NO_INPUT_INJECTION,
      );
      expect(res.headers['content-type']).toBe('text/event-stream');
      expect(res.headers['cache-control']).toMatch(/no-cache/);

      const allWrites = res.writes.join('');
      // Every frame is `data: <json>\n\n`.
      const frames = allWrites.split('\n\n').filter((f) => f.length > 0);
      expect(frames.length).toBe(3);
      for (const frame of frames) {
        expect(frame.startsWith('data: ')).toBe(true);
        const json = JSON.parse(frame.slice('data: '.length));
        expect(['token', 'done']).toContain(json.type);
      }
      // Token frames carry text.
      const parsed = frames.map((f) => JSON.parse(f.slice('data: '.length)));
      expect(parsed[0]).toEqual({ type: 'token', text: 'Hello' });
      expect(parsed[1]).toEqual({ type: 'token', text: ' world' });
      expect(parsed[2]).toEqual({ type: 'done', sources });
      expect(res.end).toHaveBeenCalled();
    });

    it('JSON envelope path is bypassed when stream=1', async () => {
      service.streamAsk.mockReturnValue(
        yieldEvents([{ type: 'done', sources: [] }]),
      );
      const req = makeFakeReq(ADMIN);
      const res = makeFakeRes();
      await controller.ask(
        req as never,
        { message: 'hi' } as ChatAskRequest,
        res as never,
        '1',
      );
      expect(service.ask).not.toHaveBeenCalled();
      expect(res.json).not.toHaveBeenCalled();
    });

    it('terminates the stream cleanly even if the consumer is still listening (no double res.end)', async () => {
      service.streamAsk.mockReturnValue(
        yieldEvents([
          { type: 'token', text: 'a' },
          { type: 'done', sources: [] },
        ]),
      );
      const req = makeFakeReq(ADMIN);
      const res = makeFakeRes();
      await controller.ask(
        req as never,
        { message: 'hi' } as ChatAskRequest,
        res as never,
        '1',
      );
      expect(res.end).toHaveBeenCalledTimes(1);
    });

    it('forwards body.history to ChatService.streamAsk (REC2-08 #2)', async () => {
      const history = [
        { role: 'user' as const, content: 'prior u' },
        { role: 'assistant' as const, content: 'prior a' },
      ];
      service.streamAsk.mockReturnValue(
        yieldEvents([{ type: 'done', sources: [] }]),
      );
      const req = makeFakeReq(ADMIN);
      const res = makeFakeRes();
      await controller.ask(
        req as never,
        { message: 'hi', history } as ChatAskRequest,
        res as never,
        '1',
      );
      expect(service.streamAsk).toHaveBeenCalledWith(
        ADMIN,
        'hi',
        history,
        expect.any(AbortSignal),
        NO_INPUT_INJECTION,
      );
    });

    it('aborts the upstream AbortSignal when the request fires "close" (REC2-08 #3)', async () => {
      let observedSignal: AbortSignal | undefined;
      service.streamAsk.mockImplementation(
        async function* (
          _user: AuthenticatedUser,
          _msg: string,
          _hist: unknown,
          signal: AbortSignal,
        ) {
          observedSignal = signal;
          yield { type: 'token', text: 'a' };
          yield { type: 'done', sources: [] };
        },
      );
      const req = makeFakeReq(ADMIN);
      const res = makeFakeRes();
      await controller.ask(
        req as never,
        { message: 'hi' } as ChatAskRequest,
        res as never,
        '1',
      );
      expect(observedSignal).toBeDefined();
      const signal = observedSignal as AbortSignal;
      expect(signal.aborted).toBe(false);
      // Fire the request 'close' listener — controller must abort the
      // signal it threaded into the service.
      for (const listener of req.closeListeners) listener();
      expect(signal.aborted).toBe(true);
    });
  });

  describe('GET /chat/history', () => {
    it('delegates to ChatService.history(user, query) and returns the page verbatim', async () => {
      const page: ChatHistoryPage = { rows: [], nextCursor: null, limit: 20 };
      service.history.mockResolvedValue(page);
      const query = { limit: 20 } as ChatHistoryQuery;
      const res = await controller.history({ user: ADMIN }, query);
      expect(res).toBe(page);
      expect(service.history).toHaveBeenCalledWith(ADMIN, query);
    });
  });

  // REC2-10 fresh-claude low #10 closure — over HTTP, the global
  // ValidationPipe runs `@MaxLength(2000)` on `ChatAskRequest.message`
  // and on each `ChatAskHistoryTurn.content`, so a body that exceeds
  // `CHAT_INPUT_MAX_LENGTH` (8KB) returns 400 before the controller's
  // sanitizer can fire. These unit-level cases call `controller.ask`
  // directly, bypassing the global pipe, to prove the
  // `InputTooLargeError → PayloadTooLargeException` translation works
  // and the defense-in-depth boundary is real for any future internal
  // caller (different controller, test fixture, …) that reaches
  // `sanitizeChatInput` with > 8KB of input.
  describe('REC2-10 low #10: InputTooLargeError → 413 (defense-in-depth, pipe bypassed)', () => {
    it('translates a > 8KB body.message to PayloadTooLargeException with input_too_large body', async () => {
      const tooLong = 'a'.repeat(CHAT_INPUT_MAX_LENGTH + 1);
      const req = makeFakeReq(ADMIN);
      const res = makeFakeRes();
      let thrown: unknown;
      await controller
        .ask(
          req as never,
          { message: tooLong } as ChatAskRequest,
          res as never,
          undefined,
        )
        .catch((err) => {
          thrown = err;
        });
      expect(thrown).toBeInstanceOf(PayloadTooLargeException);
      expect((thrown as PayloadTooLargeException).getResponse()).toEqual({
        error: 'input_too_large',
        maxLength: CHAT_INPUT_MAX_LENGTH,
      });
      expect(service.ask).not.toHaveBeenCalled();
      expect(service.streamAsk).not.toHaveBeenCalled();
    });

    it('translates a > 8KB history[i].content to PayloadTooLargeException too (history sanitized per-turn)', async () => {
      const tooLong = 'a'.repeat(CHAT_INPUT_MAX_LENGTH + 1);
      const req = makeFakeReq(ADMIN);
      const res = makeFakeRes();
      await expect(
        controller.ask(
          req as never,
          {
            message: 'hi',
            history: [{ role: 'user', content: tooLong }],
          } as ChatAskRequest,
          res as never,
          undefined,
        ),
      ).rejects.toBeInstanceOf(PayloadTooLargeException);
      expect(service.ask).not.toHaveBeenCalled();
      expect(service.streamAsk).not.toHaveBeenCalled();
    });
  });

  // ─────────────────────────────────────────────────────────────────────
  // POST /chat/intent — issue 14 (REQ-AI-EVAL-M1-005)
  // ─────────────────────────────────────────────────────────────────────

  describe('POST /chat/intent — RBAC + sanitizer + delegation', () => {
    it('Roles allows Owner, Admin, AND Viewer (intent extraction is read-only)', () => {
      expect(rolesOn('intent')).toEqual(['Owner', 'Admin', 'Viewer']);
    });

    it('delegates to ChatIntentService.classify and returns the response verbatim', async () => {
      const expected: ChatIntentResponse = {
        intent: 'create_task',
        draft: {
          title: 'Fix the SSL cert',
          description: null,
          category: 'Engineering',
          priority: 'high',
          tags: ['security'],
          estimatedEffort: 2,
        },
      };
      intentService.classify.mockResolvedValue(expected);
      const out = await controller.intent(
        { user: ADMIN } as { user: AuthenticatedUser },
        { message: 'Create a task to fix the SSL cert' } as ChatIntentRequest,
      );
      expect(intentService.classify).toHaveBeenCalledWith(
        ADMIN,
        'Create a task to fix the SSL cert',
      );
      expect(out).toEqual(expected);
    });

    it('strips control chars from the message before forwarding (issue 10 sanitizer)', async () => {
      intentService.classify.mockResolvedValue({ intent: 'query' });
      await controller.intent(
        { user: ADMIN } as { user: AuthenticatedUser },
        { message: 'Create\x07a task' } as ChatIntentRequest,
      );
      expect(intentService.classify).toHaveBeenCalledWith(
        ADMIN,
        'Createa task',
      );
    });

    it('returns 413 PayloadTooLargeException when message > 8KB (defense-in-depth past the DTO 2000-char cap)', async () => {
      const tooLong = 'a'.repeat(CHAT_INPUT_MAX_LENGTH + 1);
      await expect(
        controller.intent(
          { user: ADMIN } as { user: AuthenticatedUser },
          { message: tooLong } as ChatIntentRequest,
        ),
      ).rejects.toBeInstanceOf(PayloadTooLargeException);
      expect(intentService.classify).not.toHaveBeenCalled();
    });

    it('maps a ZodError from the classifier to 502 BadGateway with {error: "llm_invalid_response"}', async () => {
      intentService.classify.mockRejectedValue(
        new z.ZodError([
          {
            code: 'invalid_type',
            expected: 'string',
            received: 'undefined',
            path: ['draft', 'title'],
            message: 'Required',
          } as never,
        ]),
      );
      await expect(
        controller.intent(
          { user: ADMIN } as { user: AuthenticatedUser },
          { message: 'q' } as ChatIntentRequest,
        ),
      ).rejects.toBeInstanceOf(BadGatewayException);
    });
  });

  // ─────────────────────────────────────────────────────────────────────
  // POST /chat/confirm-create — issue 14
  // ─────────────────────────────────────────────────────────────────────

  describe('POST /chat/confirm-create — confirmation flag is the security boundary', () => {
    const sampleDraft: ChatTaskDraft = {
      title: 'Fix the SSL cert',
      description: null,
      category: 'Engineering',
      priority: 'high',
      tags: ['security'],
      estimatedEffort: 2,
    };

    it('Roles allows Owner, Admin only — Viewer is blocked at the guard (matches POST /tasks)', () => {
      expect(rolesOn('confirmCreate')).toEqual(['Owner', 'Admin']);
    });

    it('delegates to ChatIntentService.confirmCreate when confirmation=true and returns the new Task', async () => {
      const created: Partial<TaskRow> = {
        id: 't-1',
        title: 'Fix the SSL cert',
        orgId: 'org-a',
      };
      intentService.confirmCreate.mockResolvedValue(created);
      const out = await controller.confirmCreate(
        { user: ADMIN } as { user: AuthenticatedUser },
        {
          confirmation: true,
          draft: sampleDraft,
        } as ConfirmCreateTaskRequest,
      );
      expect(intentService.confirmCreate).toHaveBeenCalledWith(
        ADMIN,
        sampleDraft,
      );
      expect(out).toBe(created);
    });

    it('returns 400 BadRequestException with {error: "confirmation_required"} when confirmation=false (no DB write)', async () => {
      let thrown: unknown;
      await controller
        .confirmCreate(
          { user: ADMIN } as { user: AuthenticatedUser },
          {
            confirmation: false,
            draft: sampleDraft,
          } as ConfirmCreateTaskRequest,
        )
        .catch((err) => {
          thrown = err;
        });
      expect(thrown).toBeInstanceOf(BadRequestException);
      expect((thrown as BadRequestException).getResponse()).toEqual({
        error: 'confirmation_required',
      });
      expect(intentService.confirmCreate).not.toHaveBeenCalled();
    });

    it('also rejects non-true truthy confirmation values (e.g., string "true") — strict equality only', async () => {
      // The DTO @IsBoolean would already 400 for strings at the
      // ValidationPipe layer, but the controller's strict-equality
      // check is the defense-in-depth gate that sits in front of the
      // service. Use a hand-tampered body that bypasses the pipe.
      let thrown: unknown;
      await controller
        .confirmCreate(
          { user: ADMIN } as { user: AuthenticatedUser },
          {
            confirmation: 'true' as unknown as boolean,
            draft: sampleDraft,
          } as ConfirmCreateTaskRequest,
        )
        .catch((err) => {
          thrown = err;
        });
      expect(thrown).toBeInstanceOf(BadRequestException);
      expect(intentService.confirmCreate).not.toHaveBeenCalled();
    });
  });

  describe('POST /chat/confirm-update — confirmation flag is the security boundary', () => {
    const updateDraft = {
      taskId: 'task-123',
      changes: { status: 'done' as const },
    };

    it('Roles allows Owner, Admin only — Viewer is blocked at the guard (matches PUT /tasks/:id)', () => {
      expect(rolesOn('confirmUpdate')).toEqual(['Owner', 'Admin']);
    });

    it('delegates to ChatIntentService.confirmUpdate when confirmation=true and returns the updated Task', async () => {
      const updated: Partial<TaskRow> = {
        id: 'task-123',
        title: 'Fix the SSL cert',
        status: 'done',
        orgId: 'org-a',
      };
      intentService.confirmUpdate.mockResolvedValue(updated);
      const out = await controller.confirmUpdate(
        { user: ADMIN } as { user: AuthenticatedUser },
        {
          confirmation: true,
          draft: updateDraft,
        } as ConfirmUpdateTaskRequest,
      );
      expect(intentService.confirmUpdate).toHaveBeenCalledWith(
        ADMIN,
        updateDraft,
      );
      expect(out).toBe(updated);
    });

    it('returns 400 BadRequestException with {error: "confirmation_required"} when confirmation=false (no DB write)', async () => {
      let thrown: unknown;
      await controller
        .confirmUpdate(
          { user: ADMIN } as { user: AuthenticatedUser },
          {
            confirmation: false,
            draft: updateDraft,
          } as ConfirmUpdateTaskRequest,
        )
        .catch((err) => {
          thrown = err;
        });
      expect(thrown).toBeInstanceOf(BadRequestException);
      expect((thrown as BadRequestException).getResponse()).toEqual({
        error: 'confirmation_required',
      });
      expect(intentService.confirmUpdate).not.toHaveBeenCalled();
    });
  });

  describe('POST /chat/confirm-delete — confirmation flag is the security boundary', () => {
    const deleteDraft = { taskId: 'task-123' };

    it('Roles allows Owner, Admin only — Viewer is blocked at the guard (matches DELETE /tasks/:id)', () => {
      expect(rolesOn('confirmDelete')).toEqual(['Owner', 'Admin']);
    });

    it('delegates to ChatIntentService.confirmDelete when confirmation=true', async () => {
      intentService.confirmDelete.mockResolvedValue(undefined);
      await controller.confirmDelete(
        { user: ADMIN } as { user: AuthenticatedUser },
        {
          confirmation: true,
          draft: deleteDraft,
        } as ConfirmDeleteTaskRequest,
      );
      expect(intentService.confirmDelete).toHaveBeenCalledWith(
        ADMIN,
        deleteDraft,
      );
    });

    it('returns 400 BadRequestException with {error: "confirmation_required"} when confirmation=false (no DB write)', async () => {
      let thrown: unknown;
      await controller
        .confirmDelete(
          { user: ADMIN } as { user: AuthenticatedUser },
          {
            confirmation: false,
            draft: deleteDraft,
          } as ConfirmDeleteTaskRequest,
        )
        .catch((err) => {
          thrown = err;
        });
      expect(thrown).toBeInstanceOf(BadRequestException);
      expect((thrown as BadRequestException).getResponse()).toEqual({
        error: 'confirmation_required',
      });
      expect(intentService.confirmDelete).not.toHaveBeenCalled();
    });
  });
});
