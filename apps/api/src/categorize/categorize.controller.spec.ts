import 'reflect-metadata';
import {
  BadGatewayException,
  PayloadTooLargeException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ROLES_KEY } from '@turbo-vets-init/auth';
import {
  type AuthenticatedUser,
  CATEGORIZATION_PRIORITIES,
  CategorizeRequest,
  ESTIMATED_EFFORT_LABELS,
  type CategorizationSuggestion,
} from '@turbo-vets-init/data';
import { OutputValidationError } from '@turbo-vets-init/ai';
import { z } from 'zod';
import { CategorizeController } from './categorize.controller';
import { CategorizeService } from './categorize.service';
import { ChatThrottlerGuard } from '../chat/chat-throttler.guard';

const ADMIN: AuthenticatedUser = {
  userId: 'u-admin-a',
  email: 'admin@a.org',
  role: 'Admin',
  orgId: 'org-a',
};

function rolesOn(method: keyof CategorizeController): unknown {
  const proto = CategorizeController.prototype as unknown as Record<
    string,
    () => unknown
  >;
  return Reflect.getMetadata(ROLES_KEY, proto[method as string]);
}

const VALID_SUGGESTION: CategorizationSuggestion = {
  category: 'Engineering',
  priority: 'High',
  tags: ['security', 'infra'],
  estimatedEffort: 'S',
};

describe('CategorizeController (issue 11 — D)', () => {
  let controller: CategorizeController;
  let service: { suggest: jest.Mock };

  beforeEach(async () => {
    service = { suggest: jest.fn() };
    const moduleRef = await Test.createTestingModule({
      controllers: [CategorizeController],
      providers: [{ provide: CategorizeService, useValue: service }],
    })
      .overrideGuard(ChatThrottlerGuard)
      .useValue({ canActivate: () => true })
      .compile();
    controller = moduleRef.get(CategorizeController);
  });

  describe('Roles wiring', () => {
    it('POST /categorize is allowed for Owner, Admin only — Viewer is blocked at the guard (matches /tasks POST)', () => {
      expect(rolesOn('categorize')).toEqual(['Owner', 'Admin']);
    });
  });

  describe('happy path', () => {
    it('delegates to CategorizeService.suggest with sanitized title + description and returns the response', async () => {
      service.suggest.mockResolvedValue(VALID_SUGGESTION);
      const body: CategorizeRequest = {
        title: 'Fix SSL cert',
        description: "The renewed cert isn't picking up on staging",
      };
      const out = await controller.categorize({ user: ADMIN }, body);
      expect(service.suggest).toHaveBeenCalledTimes(1);
      const arg = service.suggest.mock.calls[0][0];
      expect(arg.user).toBe(ADMIN);
      expect(arg.title).toBe('Fix SSL cert');
      expect(arg.description).toBe(
        "The renewed cert isn't picking up on staging",
      );
      expect(out).toEqual(VALID_SUGGESTION);
    });

    it('passes empty description as undefined to the service when not supplied', async () => {
      service.suggest.mockResolvedValue(VALID_SUGGESTION);
      await controller.categorize({ user: ADMIN }, { title: 'Fix it' });
      const arg = service.suggest.mock.calls[0][0];
      expect(arg.description).toBeUndefined();
    });

    it('strips control chars from title/description before forwarding to the service (issue 10 sanitizer)', async () => {
      service.suggest.mockResolvedValue(VALID_SUGGESTION);
      // \x07 = BEL (ASCII control). \u200B = zero-width space (Cf).
      // Both must be stripped by sanitizeChatInput before the service call.
      await controller.categorize(
        { user: ADMIN },
        {
          title: 'Fix\x07SSL cert',
          description: 'staging\u200Bstuff',
        },
      );
      const arg = service.suggest.mock.calls[0][0];
      expect(arg.title).toBe('FixSSL cert');
      expect(arg.description).toBe('stagingstuff');
    });
  });

  describe('error mapping', () => {
    it('maps ZodError (malformed LLM response) to 502 BadGateway with {error: "llm_invalid_response"}', async () => {
      service.suggest.mockRejectedValue(
        new z.ZodError([
          {
            code: 'invalid_type',
            expected: 'string',
            received: 'undefined',
            path: ['priority'],
            message: 'Required',
          } as never,
        ]),
      );
      await expect(
        controller.categorize({ user: ADMIN }, { title: 'Fix bug' }),
      ).rejects.toBeInstanceOf(BadGatewayException);
      try {
        await controller.categorize({ user: ADMIN }, { title: 'Fix bug' });
      } catch (err) {
        const resp = (err as BadGatewayException).getResponse() as Record<
          string,
          unknown
        >;
        expect(resp.error).toBe('llm_invalid_response');
      }
    });

    it('maps OutputValidationError to 502 BadGateway with the same shape', async () => {
      service.suggest.mockRejectedValue(
        new OutputValidationError({
          schemaName: 'CategorizationSuggestion',
          message: 'failed schema',
          cause: new Error('bad'),
        }),
      );
      await expect(
        controller.categorize({ user: ADMIN }, { title: 'Fix bug' }),
      ).rejects.toBeInstanceOf(BadGatewayException);
    });

    it('throws PayloadTooLargeException (HTTP 413) when sanitizer reports input_too_large (defense-in-depth past the DTO cap)', async () => {
      // Use a description JUST under the DTO cap (4000) but expand it by
      // a runaway sanitizer-side check is irrelevant — instead, simulate
      // an input that would be rejected by the sanitizer's
      // CHAT_INPUT_MAX_LENGTH (8KB). Combined with a normal title we go
      // over 8KB.
      const huge = 'x'.repeat(9000);
      // The DTO @MaxLength(4000) would normally catch this at
      // ValidationPipe, but the controller unit test does not run the
      // pipe — so we exercise the controller's own sanitizer boundary.
      await expect(
        controller.categorize(
          { user: ADMIN },
          { title: 'ok', description: huge },
        ),
      ).rejects.toBeInstanceOf(PayloadTooLargeException);
      expect(service.suggest).not.toHaveBeenCalled();
    });

    it('rejects when the LLM returns a malformed structured payload that the schema cannot validate (UnprocessableEntity does NOT happen — must be 502)', async () => {
      // We never want a 422 for an LLM-side failure; that would let a
      // malformed model masquerade as a client error.
      service.suggest.mockRejectedValue(
        new z.ZodError([
          {
            code: 'invalid_type',
            expected: 'string',
            received: 'undefined',
            path: ['priority'],
            message: 'Required',
          } as never,
        ]),
      );
      await expect(
        controller.categorize({ user: ADMIN }, { title: 'Fix bug' }),
      ).rejects.not.toBeInstanceOf(UnprocessableEntityException);
    });
  });

  describe('schema enums match libs/data contract (defense against drift)', () => {
    it('valid suggestion priority is one of CATEGORIZATION_PRIORITIES', () => {
      expect(CATEGORIZATION_PRIORITIES as readonly string[]).toContain(
        VALID_SUGGESTION.priority,
      );
    });

    it('valid suggestion estimatedEffort is one of ESTIMATED_EFFORT_LABELS', () => {
      expect(ESTIMATED_EFFORT_LABELS as readonly string[]).toContain(
        VALID_SUGGESTION.estimatedEffort,
      );
    });
  });
});
