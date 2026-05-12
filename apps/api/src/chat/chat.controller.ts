import {
  BadGatewayException,
  BadRequestException,
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  PayloadTooLargeException,
  Post,
  Query,
  Req,
  Res,
  UseGuards,
} from '@nestjs/common';
import { Roles } from '@turbo-vets-init/auth';
import {
  CHAT_INPUT_MAX_LENGTH,
  InputTooLargeError,
  LLM_INVALID_RESPONSE_CODE,
  OutputValidationError,
  sanitizeChatInput,
} from '@turbo-vets-init/ai';
import {
  type AuthenticatedUser,
  ChatAskRequest,
  type ChatAskResponse,
  type ChatHistoryPage,
  ChatHistoryQuery,
  ChatIntentRequest,
  type ChatIntentResponse,
  ConfirmCreateTaskRequest,
  ConfirmDeleteTaskRequest,
  ConfirmUpdateTaskRequest,
  type Task as TaskRow,
} from '@turbo-vets-init/data';
import type { Response } from 'express';
import { ZodError } from 'zod';
import { ChatIntentService } from './chat-intent.service';
import { ChatThrottlerGuard } from './chat-throttler.guard';
import { ChatService } from './chat.service';

/**
 * Minimal Express-request shape the controller actually uses. The JWT
 * guard attaches `user`; the streaming branch listens for client `close`
 * to abort the upstream LLM iterator early. We don't depend on the full
 * Express type here so the JSON-path unit tests can pass plain `{ user }`
 * objects without constructing an Express stub.
 */
interface ChatRequest {
  user: AuthenticatedUser;
  on?: (event: 'close', cb: () => void) => unknown;
}

@Controller('chat')
export class ChatController {
  constructor(
    private readonly chat: ChatService,
    private readonly intents: ChatIntentService,
  ) {}

  @Roles('Owner', 'Admin', 'Viewer')
  @UseGuards(ChatThrottlerGuard)
  @Post('ask')
  @HttpCode(HttpStatus.OK)
  async ask(
    @Req() req: ChatRequest,
    @Body() body: ChatAskRequest,
    @Res() res: Response,
    @Query('stream') stream?: string,
  ): Promise<void> {
    // Issue 10 — guardrails layer 1: sanitize the chat input AND each
    // history turn. Throws PayloadTooLargeException (HTTP 413) for
    // messages > 8KB BEFORE any LLM call is made (PLAN.md §B3 #7).
    // The 2000-char DTO @MaxLength catches smaller-but-still-too-large
    // inputs at 400; this is the larger-input boundary that returns
    // 413.
    //
    // REC2-10 codex high #4 closure: history turns also pass through
    // sanitizeChatInput so a malicious client cannot smuggle prompt-
    // injection text, control characters, or zero-width-split injection
    // phrases into the LLM prompt by stuffing them into the optional
    // `history` array. Per-turn @MaxLength(2000) on ChatAskHistoryTurn
    // already caps each turn's length, so InputTooLargeError cannot
    // fire here in practice — but the sanitizer also strips control
    // characters and FLAGS injection patterns for downstream audit.
    let sanitizedMessage: string;
    let sanitizedHistory: ChatAskRequest['history'] | undefined;
    let inputInjectionPatternHit = false;
    try {
      const messageResult = sanitizeChatInput(body.message);
      sanitizedMessage = messageResult.sanitized;
      inputInjectionPatternHit = messageResult.injectionPatternHit;
      sanitizedHistory = body.history?.map((turn) => ({
        role: turn.role,
        content: sanitizeHistoryTurn(turn.content),
      }));
    } catch (err) {
      if (err instanceof InputTooLargeError) {
        throw new PayloadTooLargeException({
          error: 'input_too_large',
          maxLength: CHAT_INPUT_MAX_LENGTH,
        });
      }
      throw err;
    }

    if (stream === '1') {
      await this.streamAsk(
        req,
        sanitizedMessage,
        sanitizedHistory,
        res,
        inputInjectionPatternHit,
      );
      return;
    }
    const result: ChatAskResponse = await this.chat.ask(
      req.user,
      sanitizedMessage,
      sanitizedHistory,
      { inputInjectionPatternHit },
    );
    res.status(HttpStatus.OK).json(result);

    function sanitizeHistoryTurn(content: string): string {
      const historyResult = sanitizeChatInput(content);
      inputInjectionPatternHit =
        inputInjectionPatternHit || historyResult.injectionPatternHit;
      return historyResult.sanitized;
    }
  }

  @Roles('Owner', 'Admin', 'Viewer')
  @Get('history')
  history(
    @Req() req: { user: AuthenticatedUser },
    @Query() query: ChatHistoryQuery,
  ): Promise<ChatHistoryPage> {
    return this.chat.history(req.user, query);
  }

  /**
   * `POST /chat/intent` — issue 14 (REQ-AI-EVAL-M1-005, Module 1's 10%
   * eval criterion). Classifies a single user message into `create_task`
   * (with a draft) or `query` (no draft). Read-only — no DB write — so
   * Viewers may call it; the actual task write is gated on
   * `POST /chat/confirm-create` whose @Roles only allow Owner/Admin.
   *
   * Sanitizes the message through the issue-10 sanitizer before
   * forwarding so a 50KB body or a control-character payload cannot reach
   * the LLM (PLAN.md §B3 #7). On a malformed structured payload from the
   * model (issue 10 adversarial scenario 6) we surface 502 with
   * `{error:'llm_invalid_response'}`, never 500.
   */
  @Roles('Owner', 'Admin', 'Viewer')
  @UseGuards(ChatThrottlerGuard)
  @Post('intent')
  @HttpCode(HttpStatus.OK)
  async intent(
    @Req() req: { user: AuthenticatedUser },
    @Body() body: ChatIntentRequest,
  ): Promise<ChatIntentResponse> {
    let sanitizedMessage: string;
    try {
      sanitizedMessage = sanitizeChatInput(body.message).sanitized;
    } catch (err) {
      if (err instanceof InputTooLargeError) {
        throw new PayloadTooLargeException({
          error: 'input_too_large',
          maxLength: CHAT_INPUT_MAX_LENGTH,
        });
      }
      throw err;
    }

    try {
      return await this.intents.classify(req.user, sanitizedMessage);
    } catch (err) {
      if (err instanceof ZodError || err instanceof OutputValidationError) {
        throw new BadGatewayException({ error: LLM_INVALID_RESPONSE_CODE });
      }
      throw err;
    }
  }

  /**
   * `POST /chat/confirm-create` — issue 14. Owner/Admin only because the
   * write side has the same role-scope as POST /tasks. The `confirmation`
   * flag is the SERVER-ENFORCED security boundary called out in the
   * issue's "RBAC / Security Considerations": a forged client that omits
   * it (or sends `false`) MUST fail with 400
   * `{error: 'confirmation_required'}`, NOT silently default to a write.
   *
   * The `draft` field is opaque between /chat/intent and /chat/confirm-
   * create — but a tampered client can always hand-edit the body before
   * posting, so the global ValidationPipe re-validates the nested DTO
   * and the service strips any server-owned keys (`orgId`, `createdById`)
   * before forwarding to TaskService.create.
   */
  @Roles('Owner', 'Admin')
  @UseGuards(ChatThrottlerGuard)
  @Post('confirm-create')
  @HttpCode(HttpStatus.CREATED)
  async confirmCreate(
    @Req() req: { user: AuthenticatedUser },
    @Body() body: ConfirmCreateTaskRequest,
  ): Promise<TaskRow> {
    if (body.confirmation !== true) {
      throw new BadRequestException({ error: 'confirmation_required' });
    }
    return this.intents.confirmCreate(req.user, body.draft);
  }

  /**
   * `POST /chat/confirm-update` — Owner/Admin only and confirmation-gated
   * like confirm-create. TaskService remains the permission boundary for
   * task visibility and cross-org checks.
   */
  @Roles('Owner', 'Admin')
  @UseGuards(ChatThrottlerGuard)
  @Post('confirm-update')
  @HttpCode(HttpStatus.OK)
  async confirmUpdate(
    @Req() req: { user: AuthenticatedUser },
    @Body() body: ConfirmUpdateTaskRequest,
  ): Promise<TaskRow> {
    if (body.confirmation !== true) {
      throw new BadRequestException({ error: 'confirmation_required' });
    }
    return this.intents.confirmUpdate(req.user, body.draft);
  }

  /**
   * `POST /chat/confirm-delete` — destructive writes require Owner/Admin
   * and an explicit confirmation flag. The delete itself delegates to
   * TaskService.remove so existing task permission checks apply.
   */
  @Roles('Owner', 'Admin')
  @UseGuards(ChatThrottlerGuard)
  @Post('confirm-delete')
  @HttpCode(HttpStatus.NO_CONTENT)
  async confirmDelete(
    @Req() req: { user: AuthenticatedUser },
    @Body() body: ConfirmDeleteTaskRequest,
  ): Promise<void> {
    if (body.confirmation !== true) {
      throw new BadRequestException({ error: 'confirmation_required' });
    }
    await this.intents.confirmDelete(req.user, body.draft);
  }

  /**
   * SSE branch for `POST /chat/ask?stream=1`. Sets the event-stream
   * headers, then writes one `data: <json>\n\n` frame per event yielded
   * by `ChatService.streamAsk`. The wire format matches `REQ-AI-FE-003`
   * verbatim ("data: {...}\n\n") so the dashboard can split on `\n\n`
   * boundaries without an SSE library. We never use Nest `@Sse()` so the
   * exact frame bytes stay under our control (matters for tests that
   * assert framing precisely).
   *
   * Client cancellation: when the underlying TCP connection closes (user
   * navigated away, panel closed) we set an `aborted` flag and break out
   * of the iterator. The agent's lazy iterator then closes on its own
   * via the AsyncIterable contract.
   */
  private async streamAsk(
    req: ChatRequest,
    message: string,
    history: ChatAskRequest['history'] | undefined,
    res: Response,
    inputInjectionPatternHit: boolean,
  ): Promise<void> {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    if (typeof res.flushHeaders === 'function') res.flushHeaders();

    // REC2-08 #3 — wire client-disconnect through to the upstream LLM.
    // Setting `aborted` only stops the for-await loop but does NOT
    // unblock a hung `iterator.next()`. The AbortController, threaded
    // into LlmClient.chatStream, makes a slow / never-yielding upstream
    // tear down promptly when the SSE socket closes.
    const abortController = new AbortController();
    let aborted = false;
    if (typeof req.on === 'function') {
      req.on('close', () => {
        aborted = true;
        abortController.abort();
      });
    }

    try {
      for await (const event of this.chat.streamAsk(
        req.user,
        message,
        history,
        abortController.signal,
        { inputInjectionPatternHit },
      )) {
        if (aborted) break;
        res.write(`data: ${JSON.stringify(event)}\n\n`);
      }
    } finally {
      if (!res.writableEnded) res.end();
    }
  }
}
