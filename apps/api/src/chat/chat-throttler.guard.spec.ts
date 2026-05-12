import { ConfigModule } from '@nestjs/config';
import { Test } from '@nestjs/testing';
import { ThrottlerModule } from '@nestjs/throttler';
import { ChatThrottlerGuard } from './chat-throttler.guard';

describe('ChatThrottlerGuard.getTracker', () => {
  async function makeGuard(): Promise<ChatThrottlerGuard> {
    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        ThrottlerModule.forRoot([{ name: 'chat', ttl: 60_000, limit: 20 }]),
      ],
      providers: [ChatThrottlerGuard],
    }).compile();
    return moduleRef.get(ChatThrottlerGuard);
  }

  it('keys throttling by req.user.userId when present (per-user, not per-IP)', async () => {
    const guard = await makeGuard();
    const tracker = await (
      guard as unknown as {
        getTracker(req: { user?: { userId: string }; ip?: string }): Promise<string>;
      }
    ).getTracker({ user: { userId: 'u-42' }, ip: '203.0.113.7' });
    expect(tracker).toBe('u-42');
  });

  it('falls back to req.ip when user is missing (defense — should not happen because JwtAuthGuard runs first)', async () => {
    const guard = await makeGuard();
    const tracker = await (
      guard as unknown as {
        getTracker(req: { ip?: string }): Promise<string>;
      }
    ).getTracker({ ip: '203.0.113.7' });
    expect(tracker).toBe('203.0.113.7');
  });

  it('falls back to "anonymous" when neither user nor ip is present', async () => {
    const guard = await makeGuard();
    const tracker = await (
      guard as unknown as {
        getTracker(req: object): Promise<string>;
      }
    ).getTracker({});
    expect(tracker).toBe('anonymous');
  });
});
