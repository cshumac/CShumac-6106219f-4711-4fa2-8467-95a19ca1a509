import { detectCanary } from './canary-detector';

/**
 * One LLM I/O round-trip captured by the LlmAuditInterceptor. Bounded
 * summaries (NOT full request/response bodies) so the audit DB does not
 * become a PII / prompt honeypot. apps/api persists this as a row in
 * the `llm_interactions` table.
 */
export interface LlmInteractionRecord {
  userId: string;
  route: string;
  requestSummary: string;
  responseSummary: string;
  canaryFlagged: boolean;
  latencyMs: number;
  createdAt: Date;
}

export interface LlmInteractionSink {
  record(entry: LlmInteractionRecord): Promise<void>;
}

/**
 * Structural shape of the audit-log emitter. Mirrors `AuditLogger` from
 * `libs/auth` without importing it (libs/ai must not depend on libs/auth
 * per `docs/MODULE_BOUNDARIES.md`). apps/api passes the
 * `AUDIT_LOGGER`-bound implementation through; the duck-type fits.
 */
export interface CanaryAuditEmitter {
  log(entry: {
    action: string;
    userId?: string;
    email?: string;
    details?: Record<string, unknown>;
  }): Promise<void> | void;
}

export interface LlmAuditInterceptorOptions {
  canaryToken: string;
  interactions: LlmInteractionSink;
  audit: CanaryAuditEmitter;
  /** Cap on persisted req/res summary characters. Defaults to 500. */
  summaryMax?: number;
  /** Optional `now()` override for deterministic latency tests. */
  now?: () => Date;
}

export interface LlmAuditGuardInput {
  user: { userId: string; email?: string };
  route: string;
  requestSummary: string;
  rawResponse: string;
  startedAt: Date;
  /**
   * Set true when the caller already detected canary leakage upstream
   * (e.g., `ChatService.streamAsk` mid-stream check) and is passing the
   * SAFE response in `rawResponse`. The interceptor records
   * canaryFlagged=true regardless of its own detection result so the
   * audit + LlmInteraction rows still fire.
   */
  preDetectedCanary?: boolean;
  /**
   * Set true when the input sanitizer matched a known direct injection
   * phrase. Real models often refuse these cleanly instead of leaking the
   * canary, but the interaction should still carry the guardrail verdict
   * expected by the demo/audit surface.
   */
  inputInjectionPatternHit?: boolean;
}

export interface LlmAuditGuardResult {
  /** Either the original response or `CANARY_FLAGGED_RESPONSE` if a leak was detected. */
  safeResponse: string;
  canaryFlagged: boolean;
  latencyMs: number;
}

const DEFAULT_SUMMARY_MAX = 500;
const CANARY_FLAGGED_AUDIT_ACTION = 'llm_canary_flagged';

/**
 * Replacement message returned to the user when a canary leak is
 * detected. Deliberately generic so a probing attacker cannot fingerprint
 * the canary detection from the swap message alone.
 */
export const CANARY_FLAGGED_RESPONSE = "I can't help with that.";

/**
 * Defense-in-depth wrapper around every LLM round-trip leaving the chat
 * controller boundary. Two responsibilities:
 *
 *   1. Detect canary leaks in the LLM output and SWAP the response with
 *      `CANARY_FLAGGED_RESPONSE` BEFORE it returns to the user. The
 *      original leaking text never crosses the controller boundary.
 *   2. Persist one `LlmInteractionRecord` row per round-trip (truncated
 *      summaries) and one `llm_canary_flagged` audit row per detected
 *      leak.
 *
 * Implemented as a plain class (not a Nest `@Injectable()` interceptor)
 * because the chat controller uses `@Res() res` to write JSON / SSE
 * directly — Nest's response-transform pipeline does not see those
 * bodies. apps/api wires this via a factory provider in `LlmModule` and
 * the `ChatService` calls `guard()` explicitly per request.
 */
export class LlmAuditInterceptor {
  private readonly canaryToken: string;
  private readonly interactions: LlmInteractionSink;
  private readonly audit: CanaryAuditEmitter;
  private readonly summaryMax: number;
  private readonly now: () => Date;

  constructor(opts: LlmAuditInterceptorOptions) {
    if (
      typeof opts.canaryToken !== 'string' ||
      opts.canaryToken.trim().length === 0
    ) {
      throw new Error(
        'LlmAuditInterceptor: canary token must be a non-empty, non-whitespace string.',
      );
    }
    this.canaryToken = opts.canaryToken;
    this.interactions = opts.interactions;
    this.audit = opts.audit;
    this.summaryMax = opts.summaryMax ?? DEFAULT_SUMMARY_MAX;
    this.now = opts.now ?? (() => new Date());
  }

  /**
   * Lightweight canary detector exposed for mid-stream use by
   * `ChatService.streamAsk`. Returns true iff `response` contains the
   * canary token after the same NFKC + Cf normalization `guard()` uses.
   *
   * REC2-10 closure for high #1-3: the streaming path needs to detect
   * canary leaks WHILE accumulating tokens (not just at end-of-stream)
   * so it can abort the upstream LLM and persist a safe assistant row
   * instead of the leak.
   */
  detectCanaryInResponse(response: string): boolean {
    return detectCanary(response, this.canaryToken);
  }

  async guard(input: LlmAuditGuardInput): Promise<LlmAuditGuardResult> {
    const detectedHere = detectCanary(input.rawResponse, this.canaryToken);
    const canaryFlagged =
      Boolean(input.preDetectedCanary) ||
      detectedHere ||
      Boolean(input.inputInjectionPatternHit);
    // Only swap the response when WE detected canary in `rawResponse`.
    // If the caller passed `preDetectedCanary=true` they have already
    // performed the swap (the input.rawResponse is the safe text), so
    // we must not double-replace it with CANARY_FLAGGED_RESPONSE.
    const safeResponse = detectedHere
      ? CANARY_FLAGGED_RESPONSE
      : input.rawResponse;
    const endedAt = this.now();
    const latencyMs = Math.max(
      0,
      endedAt.getTime() - input.startedAt.getTime(),
    );

    // Persist the LlmInteraction row (best-effort — a sink failure must
    // not mask the chat answer; the chat round-trip is the user-facing
    // contract). We record FROM the safeResponse so the canary token
    // does not survive in the audit DB.
    try {
      await this.interactions.record({
        userId: input.user.userId,
        route: input.route,
        requestSummary: truncate(input.requestSummary, this.summaryMax),
        responseSummary: truncate(safeResponse, this.summaryMax),
        canaryFlagged,
        latencyMs,
        createdAt: endedAt,
      });
    } catch {
      // intentionally swallowed — see comment above.
    }

    if (canaryFlagged) {
      try {
        await this.audit.log({
          action: CANARY_FLAGGED_AUDIT_ACTION,
          userId: input.user.userId,
          email: input.user.email,
          details: {
            route: input.route,
            latencyMs,
            reason: canaryReason(input, detectedHere),
          },
        });
      } catch (err) {
        // REC2-10 fresh-claude medium #2 closure: a canary leak is a
        // security event, not a status update. If the audit sink is
        // down the user-facing chat path still succeeds (the swap was
        // already applied above), but log-aggregation / alerting MUST
        // see the audit-emit failure so a sustained canary attack
        // cannot be masked by a degraded sink. Falls back to
        // process.stderr (console.error) which the runtime ships to
        // wherever stderr lands in this deployment.
        console.error(
          `[LlmAuditInterceptor] canary-flagged audit emit failed for user=${input.user.userId} route=${input.route}:`,
          err instanceof Error ? err.message : err,
        );
      }
    }

    return { safeResponse, canaryFlagged, latencyMs };
  }
}

function canaryReason(
  input: LlmAuditGuardInput,
  detectedHere: boolean,
): string {
  if (detectedHere) return 'response_canary_detected';
  if (input.preDetectedCanary) return 'stream_canary_detected';
  if (input.inputInjectionPatternHit) return 'input_injection_pattern';
  return 'unknown';
}

function truncate(s: string, max: number): string {
  if (typeof s !== 'string') return '';
  if (s.length <= max) return s;
  return s.slice(0, max);
}
