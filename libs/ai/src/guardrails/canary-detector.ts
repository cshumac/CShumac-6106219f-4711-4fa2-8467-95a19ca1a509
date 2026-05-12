/**
 * Default canary token. Mirrors the `CANARY_TOKEN` env default in
 * `docs/issues/00-sprint-plan.md` / PLAN.md Phase 7. Long, opaque,
 * unmistakable when present in an LLM response.
 */
export const DEFAULT_CANARY_TOKEN = '__SYSTEM_BOUNDARY_42__';

/**
 * Detect a canary leak in an LLM response. Returns true iff the canary
 * token appears anywhere in the response after NFKC normalization and
 * Unicode format/control character stripping.
 *
 * Refuses an empty / whitespace-only canary because a blank token would
 * match every string — silently turning every legitimate answer into a
 * false-positive flag.
 *
 * REC2-10 fresh-claude #5: substring `.includes()` is trivially evaded
 * with zero-width space (U+200B), word joiner (U+2060), bidi marks
 * (U+202A-202E), BOM (U+FEFF), and other format characters that render
 * invisibly but split the canary from a naive scan. Two-step normalize:
 *
 *   1. NFKC — collapses Unicode lookalikes / compatibility variants
 *   2. Strip /[\\p{Cf}\\p{Cc}]/u — removes format + control characters
 *      (zero-width, bidi, surrogates, soft hyphen, …)
 *
 * The token itself is normalized the same way before comparison so a
 * caller that legitimately uses a canary containing format characters
 * isn't broken. Encoding-based evasions (base64, hex, spelled-out, HTML
 * entities) are NOT addressed here — the actual security boundary is
 * the system-prompt instruction + scope-bounded retrieval. Canary
 * detection is a tripwire signal, not the boundary.
 */
export function detectCanary(response: string, token: string): boolean {
  if (typeof token !== 'string' || token.trim().length === 0) {
    throw new Error(
      'detectCanary: canary token must be a non-empty, non-whitespace string.',
    );
  }
  if (typeof response !== 'string' || response.length === 0) return false;
  return normalizeForCanary(response).includes(normalizeForCanary(token));
}

const FORMAT_OR_CONTROL_RE = /[\p{Cf}\p{Cc}]/gu;

function normalizeForCanary(s: string): string {
  return s.normalize('NFKC').replace(FORMAT_OR_CONTROL_RE, '');
}
