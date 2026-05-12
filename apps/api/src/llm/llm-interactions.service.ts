import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import type {
  LlmInteractionPage,
  LlmInteractionQuery,
} from '@turbo-vets-init/data';
import { Repository } from 'typeorm';
import { LlmInteraction } from './llm-interaction.entity';

const DEFAULT_LIMIT = 5;

@Injectable()
export class LlmInteractionsService {
  constructor(
    @InjectRepository(LlmInteraction)
    private readonly rows: Repository<LlmInteraction>,
  ) {}

  async list(query: LlmInteractionQuery): Promise<LlmInteractionPage> {
    const limit =
      typeof query.limit === 'number' ? query.limit : DEFAULT_LIMIT;
    const offset = typeof query.offset === 'number' ? query.offset : 0;

    const where: Record<string, unknown> = {};
    if (query.userId) where['userId'] = query.userId;
    if (typeof query.canaryFlagged === 'boolean') {
      where['canaryFlagged'] = query.canaryFlagged;
    }

    const [rows, total] = await this.rows.findAndCount({
      where,
      order: { createdAt: 'DESC' },
      take: limit,
      skip: offset,
    });

    return { rows, total, limit, offset };
  }
}
