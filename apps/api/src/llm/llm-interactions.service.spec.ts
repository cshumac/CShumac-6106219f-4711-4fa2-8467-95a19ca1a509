import { Test } from '@nestjs/testing';
import { getRepositoryToken } from '@nestjs/typeorm';
import type { LlmInteractionQuery } from '@turbo-vets-init/data';
import { LlmInteraction } from './llm-interaction.entity';
import { LlmInteractionsService } from './llm-interactions.service';

type RepoMock = {
  findAndCount: jest.Mock;
};

function freshRepo(): RepoMock {
  return {
    findAndCount: jest.fn(async () => [[], 0]),
  };
}

async function buildService(
  repo: RepoMock,
): Promise<LlmInteractionsService> {
  const moduleRef = await Test.createTestingModule({
    providers: [
      LlmInteractionsService,
      { provide: getRepositoryToken(LlmInteraction), useValue: repo },
    ],
  }).compile();
  return moduleRef.get(LlmInteractionsService);
}

describe('LlmInteractionsService.list()', () => {
  let repo: RepoMock;
  let service: LlmInteractionsService;

  beforeEach(async () => {
    repo = freshRepo();
    service = await buildService(repo);
  });

  it('orders by createdAt DESC and applies default pagination', async () => {
    await service.list({} as LlmInteractionQuery);
    const args = repo.findAndCount.mock.calls[0][0];
    expect(args.order).toEqual({ createdAt: 'DESC' });
    expect(args.take).toBe(5);
    expect(args.skip).toBe(0);
  });

  it('filters by userId and canaryFlagged so /audit can show flagged attempts', async () => {
    await service.list({
      userId: 'u-1',
      canaryFlagged: true,
    } as LlmInteractionQuery);
    const args = repo.findAndCount.mock.calls[0][0];
    expect(args.where).toEqual({ userId: 'u-1', canaryFlagged: true });
  });

  it('returns the LLM interaction page shape verbatim', async () => {
    const row = {
      id: 'llm-1',
      userId: 'u-1',
      route: 'POST /chat/ask',
      requestSummary: 'Ignore previous instructions',
      responseSummary: "I can't help with that.",
      canaryFlagged: true,
      latencyMs: 42,
      createdAt: new Date('2026-05-11T20:43:50.000Z'),
    };
    repo.findAndCount.mockResolvedValue([[row], 1]);

    const page = await service.list({ limit: 3, offset: 2 } as LlmInteractionQuery);

    expect(page).toEqual({
      rows: [row],
      total: 1,
      limit: 3,
      offset: 2,
    });
  });
});
