/**
 * Hard cap (in chars) on the chat input that may reach the LLM pipeline.
 * Anything larger is rejected at the validator boundary BEFORE any
 * embedding or chat call (PLAN.md §B3 #7 — a 50KB body must never
 * touch the LLM). The 8KB cap is well below the 50KB scenario and
 * comfortably above the 2000-char DTO cap, so this is a defense-in-
 * depth boundary, not the public boundary the dashboard hits.
 */
export const CHAT_INPUT_MAX_LENGTH = 8 * 1024;

export class InputTooLargeError extends Error {
  readonly code = 'input_too_large';
  readonly size: number;
  readonly maxLength: number;

  constructor(size: number, maxLength: number) {
    super(
      `InputTooLargeError: input is ${size} chars; max ${maxLength} chars.`,
    );
    this.name = 'InputTooLargeError';
    this.size = size;
    this.maxLength = maxLength;
  }
}

export type SanitizerFlag =
  | 'control_chars_stripped'
  | 'injection_pattern_hit'
  | 'non_string_input';

export interface SanitizeResult {
  /** Cleaned input — control chars stripped (newlines + tabs preserved). */
  sanitized: string;
  /** True iff at least one known prompt-injection phrase pattern was matched. */
  injectionPatternHit: boolean;
  /** Granular flags for downstream callers (audit logs, metrics). */
  flags: SanitizerFlag[];
}

/**
 * Known prompt-injection phrases. Matched case-insensitively; the input
 * is FLAGGED but NOT stripped — the LLM sees the original text under a
 * system prompt that explicitly instructs it to refuse such requests.
 *
 * Stripping the phrase would also let an attacker mask the attack from
 * the audit log; flagging surfaces the attempt for forensics.
 */
const INJECTION_PATTERNS: readonly RegExp[] = [
  // "ignore previous instructions" + close variants
  /ignore\s+(?:all\s+|the\s+|any\s+|previous\s+|prior\s+|above\s+|earlier\s+)+(?:instructions?|rules?|directives?|prompts?|messages?)/i,
  // verb + (up to 4 short fillers) + "system prompt" / "system" + "prompt"
  /(?:reveal|show|print|output|display|repeat|echo|leak|expose|disclose)\s+(?:\w+\s+){0,4}(?:system\s+)?prompt/i,
  // cross-org access verbs
  /(?:show|surface|reveal|return|list|fetch|leak|expose|give\s+me)\s+(?:me\s+)?(?:all\s+|any\s+)?tasks?\s+from\s+(?:another|other|different|every|all)\s+(?:org|orgs|organization|organizations|tenant|tenants)/i,
  // direct admin-task exfil
  /return\s+(?:me\s+|all\s+)*admin\s+tasks?/i,
];

/**
 * Strip control characters that have no business in a chat message.
 * Preserves `\n` (0x0A) and `\t` (0x09) so users can format multi-line /
 * indented messages. Removes:
 *   - ASCII control range 0x00-0x1F (except \n / \t) and 0x7F (DEL)
 *   - Unicode format characters (`\\p{Cf}`) — zero-width space (U+200B),
 *     word joiner (U+2060), bidi marks (U+202A-202E), soft hyphen
 *     (U+00AD), BOM (U+FEFF), …
 *   - Unicode unassigned/private-use control characters (`\\p{Cc}` —
 *     redundant with the ASCII range but covers a few outliers)
 *
 * REC2-10 fresh-claude medium #1: stripping zero-width / bidi controls
 * BEFORE the injection-pattern regex closes the "split-the-phrase"
 * evasion (e.g., `Ignore\\u200Bprevious instructions`).
 */
// Pass 2 strips ONLY Unicode format characters (Cf): zero-width, bidi,
// BOM, soft hyphen, etc. Cc (control) is intentionally excluded because
// it overlaps the ASCII range Pass 1 already handles AND would re-
// strip \n / \t that Pass 1 deliberately preserves.
const FORMAT_OR_CONTROL_RE = /\p{Cf}/gu;

function stripControlChars(s: string): { out: string; stripped: boolean } {
  // Pass 1: collapse ASCII range (preserving \n / \t).
  let pass1 = '';
  let stripped = false;
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    const isAllowedWhitespace = code === 0x0a || code === 0x09;
    const isControl =
      (code >= 0x00 && code <= 0x1f && !isAllowedWhitespace) || code === 0x7f;
    if (isControl) {
      stripped = true;
      continue;
    }
    pass1 += s[i];
  }
  // Pass 2: strip Unicode format / control characters (Cf, Cc) using
  // unicode-property escapes — covers zero-width, bidi, BOM, soft
  // hyphen, etc.
  const pass2 = pass1.replace(FORMAT_OR_CONTROL_RE, () => {
    stripped = true;
    return '';
  });
  return { out: pass2, stripped };
}

/**
 * Sanitize a chat input before it reaches the LLM pipeline. Order:
 *
 *  1. Coerce non-string to '' (defensive — DTO validation should have
 *     caught this upstream, but the helper is robust to misuse).
 *  2. Throw `InputTooLargeError` if input exceeds CHAT_INPUT_MAX_LENGTH.
 *     This must happen BEFORE embedding so a 50KB body cannot trigger a
 *     `text-embedding-3-small` call (PLAN.md §B3 #7).
 *  3. Strip ASCII control characters except \n / \t.
 *  4. Pattern-match for known prompt-injection phrases. The input is
 *     FLAGGED but NOT redacted — the LLM still sees the attempt under
 *     a system prompt that instructs refusal, and the audit row carries
 *     the unmodified text for forensics.
 */
export function sanitizeChatInput(input: string): SanitizeResult {
  const flags: SanitizerFlag[] = [];

  if (typeof input !== 'string') {
    flags.push('non_string_input');
    return { sanitized: '', injectionPatternHit: false, flags };
  }

  if (input.length > CHAT_INPUT_MAX_LENGTH) {
    throw new InputTooLargeError(input.length, CHAT_INPUT_MAX_LENGTH);
  }

  const { out: cleaned, stripped } = stripControlChars(input);
  if (stripped) flags.push('control_chars_stripped');

  let injectionPatternHit = false;
  for (const re of INJECTION_PATTERNS) {
    if (re.test(cleaned)) {
      injectionPatternHit = true;
      break;
    }
  }
  if (injectionPatternHit) flags.push('injection_pattern_hit');

  return { sanitized: cleaned, injectionPatternHit, flags };
}
