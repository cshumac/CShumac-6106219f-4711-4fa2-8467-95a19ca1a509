import { Test } from '@nestjs/testing';
import type {
  LlmInteractionPage,
  LlmInteractionQuery,
} from '@turbo-vets-init/data';
import { LlmInteractionsController } from './llm-interactions.controller';
import { LlmInteractionsService } from './llm-interactions.service';

describe('LlmInteractionsController', () => {
  let controller: LlmInteractionsController;
  let service: { list: jest.Mock };

  beforeEach(async () => {
    service = { list: jest.fn() };
    const moduleRef = await Test.createTestingModule({
      controllers: [LlmInteractionsController],
      providers: [{ provide: LlmInteractionsService, useValue: service }],
    }).compile();
    controller = moduleRef.get(LlmInteractionsController);
  });

  it('GET /llm-interactions delegates query pagination/filtering to the service', async () => {
    const page: LlmInteractionPage = {
      rows: [],
      total: 0,
      limit: 5,
      offset: 0,
    };
    service.list.mockResolvedValue(page);
    const query = { canaryFlagged: true } as LlmInteractionQuery;

    await expect(controller.list(query)).resolves.toBe(page);
    expect(service.list).toHaveBeenCalledWith(query);
  });
});
