import {
  BadGatewayException,
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  PayloadTooLargeException,
  Post,
  Req,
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
  type CategorizationSuggestion,
  CategorizeRequest,
} from '@turbo-vets-init/data';
import { ZodError } from 'zod';
import { ChatThrottlerGuard } from '../chat/chat-throttler.guard';
import { CategorizeService } from './categorize.service';

@Controller('categorize')
export class CategorizeController {
  constructor(private readonly svc: CategorizeService) {}

  /**
   * `POST /categorize` — Smart Categorization (issue 11 — D).
   *
   * Owner/Admin only — Viewer cannot create tasks (Roles match `/tasks`
   * POST), so they have no need for suggestions either. The
   * `ChatThrottlerGuard` reuses the per-user `MAX_CHAT_REQUESTS_PER_MINUTE`
   * envelope — categorize and chat together cap a single user's LLM
   * spend per minute (issue 10 — H).
   *
   * Sanitizes title + description through the issue-10 input sanitizer
   * before forwarding so a malicious payload cannot inject control
   * characters or zero-width markers into the LLM prompt. The 4KB DTO
   * cap on `description` keeps the payload below the 8KB sanitizer
   * boundary by default; the `InputTooLargeError → 413` translation
   * stays in place as defense-in-depth in case a future DTO change lifts
   * the cap.
   *
   * On a malformed LLM response (issue 10 adversarial scenario 6 —
   * `ZodError` from `generateStructured` or `OutputValidationError` from
   * the standalone validator) the controller returns 502 Bad Gateway
   * with `{error: 'llm_invalid_response'}`. Never 500 (would mask the
   * model failure as a server bug) and never 422 (would mask it as a
   * client bug).
   */
  @Roles('Owner', 'Admin')
  @UseGuards(ChatThrottlerGuard)
  @Post()
  @HttpCode(HttpStatus.OK)
  async categorize(
    @Req() req: { user: AuthenticatedUser },
    @Body() body: CategorizeRequest,
  ): Promise<CategorizationSuggestion> {
    let sanitizedTitle: string;
    let sanitizedDescription: string | undefined;
    try {
      sanitizedTitle = sanitizeChatInput(body.title).sanitized;
      sanitizedDescription =
        body.description === undefined
          ? undefined
          : sanitizeChatInput(body.description).sanitized;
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
      return await this.svc.suggest({
        user: req.user,
        title: sanitizedTitle,
        description: sanitizedDescription,
      });
    } catch (err) {
      if (err instanceof ZodError || err instanceof OutputValidationError) {
        throw new BadGatewayException({ error: LLM_INVALID_RESPONSE_CODE });
      }
      throw err;
    }
  }
}
