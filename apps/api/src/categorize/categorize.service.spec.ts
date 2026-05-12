import 'reflect-metadata';
import {
  CategorizationService,
  type LlmAuditInterceptor,
  StubLlmClient,
} from '@turbo-vets-init/ai';
import type { AuditLogger } from '@turbo-vets-init/auth';
import type {
  AuthenticatedUser,
  CategorizationSuggestion,
} from '@turbo-vets-init/data';
import { CategorizeService } from './categorize.service';

const OWNER: AuthenticatedUser = {
  userId: 'u-owner-a',
  email: 'owner@a.org',
  role: 'Owner',
  orgId: 'org-a',
};

class CapturingAuditLogger implements AuditLogger {
  public entries: Array<{ action: string; details?: Record<string, unknown> }> = [];
  log(entry: {
    action: string;
    userId?: string;
    email?: string;
    details?: Record<string, unknown>;
  }): void {
    this.entries.push({ action: entry.action, details: entry.details });
  }
}

class CapturingInteractionSink {
  public records: Array<{
    userId: string;
    route: string;
    requestSummary: string;
    responseSummary: string;
    canaryFlagged: boolean;
    latencyMs: number;
    createdAt: Date;
  }> = [];
  async record(entry: this['records'][number]): Promise<void> {
    this.records.push(entry);
  }
}

import { LlmAuditInterceptor as LlmAuditInterceptorImpl } from '@turbo-vets-init/ai';

function buildInterceptor(audit: AuditLogger): {
  interceptor: LlmAuditInterceptor;
  sink: CapturingInteractionSink;
} {
  const sink = new CapturingInteractionSink();
  const interceptor = new LlmAuditInterceptorImpl({
    canaryToken: '__CANARY_TEST__',
    interactions: sink,
    audit: {
      log: (entry) => audit.log(entry),
    },
  }) as unknown as LlmAuditInterceptor;
  return { interceptor, sink };
}

describe('CategorizeService (issue 11 — D)', () => {
  it('returns the canned StubLlmClient suggestion for "Fix SSL cert" verbatim per the AC', async () => {
    const audit = new CapturingAuditLogger();
    const { interceptor, sink } = buildInterceptor(audit);
    const llm = new StubLlmClient();
    const llmCategorization = new CategorizationService(llm);
    const svc = new CategorizeService(llmCategorization, audit, interceptor);

    const out: CategorizationSuggestion = await svc.suggest({
      user: OWNER,
      title: 'Fix SSL cert',
      description: "The renewed cert isn't picking up on staging.",
    });
    expect(out.category).toBe('Engineering');
    expect(out.priority).toBe('High');
    expect(out.tags).toEqual(['security', 'infra', 'ssl']);
    expect(out.estimatedEffort).toBe('S');
    // One interaction row per /categorize call.
    expect(sink.records).toHaveLength(1);
    expect(sink.records[0].route).toBe('POST /categorize');
    expect(sink.records[0].userId).toBe('u-owner-a');
    expect(sink.records[0].canaryFlagged).toBe(false);
  });

  it('emits a "task_categorize_suggested" audit row per call (track acceptance rate metric)', async () => {
    const audit = new CapturingAuditLogger();
    const { interceptor } = buildInterceptor(audit);
    const llm = new StubLlmClient();
    const svc = new CategorizeService(
      new CategorizationService(llm),
      audit,
      interceptor,
    );
    await svc.suggest({
      user: OWNER,
      title: 'Buy groceries',
      description: 'eggs, milk',
    });
    const actions = audit.entries.map((e) => e.action);
    expect(actions).toContain('task_categorize_suggested');
    const row = audit.entries.find(
      (e) => e.action === 'task_categorize_suggested',
    );
    expect(row?.details).toBeDefined();
    expect(row?.details?.promptVersion).toMatch(/^\d+\.\d+\.\d+$/);
    expect(row?.details?.schemaName).toBe('CategorizationSuggestion');
  });

  it('produces deterministic but bucketed suggestions across keyword inputs', async () => {
    const audit = new CapturingAuditLogger();
    const { interceptor } = buildInterceptor(audit);
    const svc = new CategorizeService(
      new CategorizationService(new StubLlmClient()),
      audit,
      interceptor,
    );
    const personal = await svc.suggest({
      user: OWNER,
      title: 'Buy groceries',
      description: 'eggs',
    });
    const ops = await svc.suggest({
      user: OWNER,
      title: 'Onboard new contractor for Q2',
      description: 'access + NDA',
    });
    expect(personal.category).toBe('Personal');
    expect(personal.priority).toBe('Low');
    expect(ops.category).toBe('Operations');
    expect(ops.priority).toBe('Medium');
  });

  it('records a canary-flagged interaction row when the LLM emits the canary in a stringified suggestion', async () => {
    // Stub the LlmClient to return a categorization payload whose tags
    // contain the canary token. Then `LlmAuditInterceptor.guard` should
    // flag the interaction (acceptance-rate metric is unaffected because
    // we still return the model's suggestion to the caller — the audit
    // row carries the flag for forensics).
    const audit = new CapturingAuditLogger();
    const { interceptor, sink } = buildInterceptor(audit);
    const fakeCategorize = {
      promptVersion: '1.0.0',
      schemaName: 'CategorizationSuggestion',
      async suggest() {
        return {
          category: 'Engineering',
          priority: 'High' as const,
          tags: ['__CANARY_TEST__'],
          estimatedEffort: 'S' as const,
        };
      },
    } as unknown as CategorizationService;
    const svc = new CategorizeService(fakeCategorize, audit, interceptor);
    await svc.suggest({ user: OWNER, title: 't', description: 'd' });
    expect(sink.records).toHaveLength(1);
    expect(sink.records[0].canaryFlagged).toBe(true);
    const flagged = audit.entries.find(
      (e) => e.action === 'llm_canary_flagged',
    );
    expect(flagged).toBeDefined();
  });
});
