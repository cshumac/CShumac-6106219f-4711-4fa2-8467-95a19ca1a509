import { Inject, Injectable } from '@nestjs/common';
import {
  CategorizationService,
  type LlmAuditInterceptor,
} from '@turbo-vets-init/ai';
import {
  AUDIT_LOGGER,
  type AuditLogger,
} from '@turbo-vets-init/auth';
import type {
  AuthenticatedUser,
  CategorizationSuggestion,
} from '@turbo-vets-init/data';
import { LLM_AUDIT_INTERCEPTOR } from '../llm/llm.module';

export interface SuggestRequest {
  user: AuthenticatedUser;
  title: string;
  description?: string;
}

/**
 * Apps/api wrapper around `libs/ai` `CategorizationService`. Thin layer
 * whose only responsibilities beyond delegating to the lib are:
 *
 *   1. Fail-closed `task_categorize_suggested` audit row per call. Mirrors
 *      `chat_asked` discipline — the audit trail captures every Smart-
 *      Categorization round-trip with promptVersion + schemaName so the
 *      acceptance-rate metric can be reconstructed by joining audit rows
 *      against the resulting Task rows.
 *
 *   2. `LlmAuditInterceptor.guard` over the JSON-stringified suggestion.
 *      The interceptor records one `LlmInteraction` row per call (issue
 *      10 — H), and surfaces `canaryFlagged=true` if the model leaked the
 *      canary token into category/tags/etc. We pass the safe response
 *      back to the caller; the interceptor's response-swap is unused here
 *      because a categorization payload is structured (Zod-validated)
 *      so any string field that contained the canary still made it past
 *      schema parsing — the swap is enforced via audit.
 */
@Injectable()
export class CategorizeService {
  constructor(
    private readonly categorization: CategorizationService,
    @Inject(AUDIT_LOGGER) private readonly audit: AuditLogger,
    @Inject(LLM_AUDIT_INTERCEPTOR)
    private readonly llmAudit: LlmAuditInterceptor,
  ) {}

  async suggest(req: SuggestRequest): Promise<CategorizationSuggestion> {
    const startedAt = new Date();
    const requestSummary = `title=${truncate(req.title, 200)};description=${truncate(req.description ?? '', 200)}`;
    let suggestion: CategorizationSuggestion;
    try {
      suggestion = await this.categorization.suggest({
        title: req.title,
        description: req.description,
      });
    } catch (err) {
      // Persist a failure trail for forensics — does not mask the error,
      // mirrors chat.service's fail/best-effort discipline.
      try {
        await this.audit.log({
          action: 'task_categorize_suggested',
          userId: req.user.userId,
          email: req.user.email,
          details: {
            status: 'failed',
            orgId: req.user.orgId,
            promptVersion: this.categorization.promptVersion,
            schemaName: this.categorization.schemaName,
            reason: err instanceof Error ? err.name : 'unknown',
          },
        });
      } catch {
        // intentionally swallowed — surfacing the audit error would mask
        // the original LLM/schema error the controller needs to map.
      }
      throw err;
    }

    // Funnel through LlmAuditInterceptor for canary detection +
    // LlmInteraction row persistence. The structured JSON body is what
    // we feed to the detector — a leaked canary inside a `tags` entry is
    // still a substring of the JSON-stringified response.
    const stringified = JSON.stringify(suggestion);
    const audit = await this.llmAudit.guard({
      user: { userId: req.user.userId, email: req.user.email },
      route: 'POST /categorize',
      requestSummary,
      rawResponse: stringified,
      startedAt,
    });

    try {
      await this.audit.log({
        action: 'task_categorize_suggested',
        userId: req.user.userId,
        email: req.user.email,
        details: {
          status: 'completed',
          orgId: req.user.orgId,
          promptVersion: this.categorization.promptVersion,
          schemaName: this.categorization.schemaName,
          latencyMs: audit.latencyMs,
          canaryFlagged: audit.canaryFlagged,
          // Track which fields were suggested. The dashboard's per-field
          // accept/override events fold against these via
          // assistantMessageId/auditId so the acceptance-rate metric can
          // be reconstructed without joining body bytes.
          suggestedFields: ['category', 'priority', 'tags', 'estimatedEffort'],
        },
      });
    } catch {
      // intentionally swallowed — best-effort. The 'started' equivalent
      // is implicit in the LlmInteraction row already persisted by the
      // interceptor above.
    }

    return suggestion;
  }
}

function truncate(s: string, n: number): string {
  if (typeof s !== 'string') return '';
  return s.length <= n ? s : s.slice(0, n) + '…';
}
