import { Controller, Get, Query } from '@nestjs/common';
import { Roles } from '@turbo-vets-init/auth';
import {
  type LlmInteractionPage,
  LlmInteractionQuery,
} from '@turbo-vets-init/data';
import { LlmInteractionsService } from './llm-interactions.service';

@Controller('llm-interactions')
export class LlmInteractionsController {
  constructor(private readonly interactions: LlmInteractionsService) {}

  @Roles('Owner', 'Admin')
  @Get()
  list(@Query() query: LlmInteractionQuery): Promise<LlmInteractionPage> {
    return this.interactions.list(query);
  }
}
