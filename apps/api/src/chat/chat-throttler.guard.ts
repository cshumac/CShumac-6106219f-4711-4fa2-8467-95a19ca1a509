import { Injectable } from '@nestjs/common';
import { ThrottlerGuard } from '@nestjs/throttler';
import type { AuthenticatedUser } from '@turbo-vets-init/data';

interface MaybeAuthenticated {
  user?: AuthenticatedUser;
  ip?: string;
}

/**
 * `ThrottlerGuard` keyed on the JWT subject (req.user.userId), not on
 * the source IP. Per `docs/issues/10-prompt-injection-guardrails.md`:
 * "Rate limit per user (extracted from JWT subject), not per IP — IP
 * is unreliable behind proxies."
 *
 * `JwtAuthGuard` is bound globally as an `APP_GUARD`, so by the time
 * this controller-level guard runs, `req.user` is populated. The
 * `ip` and `'anonymous'` fallbacks are defensive — they cannot fire on
 * the authenticated /chat/ask path but keep the guard reusable.
 */
@Injectable()
export class ChatThrottlerGuard extends ThrottlerGuard {
  protected override getTracker(req: MaybeAuthenticated): Promise<string> {
    if (req.user?.userId) return Promise.resolve(req.user.userId);
    if (req.ip) return Promise.resolve(req.ip);
    return Promise.resolve('anonymous');
  }
}
