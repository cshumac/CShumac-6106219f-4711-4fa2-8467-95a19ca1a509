import {
  STANDUP_REPORT_PROMPT_VERSION,
  type StandupTaskSummary,
} from '../prompts/standup-report.prompt';
import type { ChatOptions, ChatResult, LlmClient } from '../llm/llm-client';
import { StandupService } from './standup.service';

class FakeLlm implements Partial<LlmClient> {
  public lastCall: ChatOptions | null = null;
  constructor(private readonly canned = '## stub markdown\n') {}

  async chat(opts: ChatOptions): Promise<ChatResult> {
    this.lastCall = opts;
    return { content: this.canned };
  }
}

const completed: StandupTaskSummary = {
  taskId: 't-1',
  title: 'Fix OAuth redirect bug',
  status: 'done',
  updatedAt: '2026-05-08T12:00:00.000Z',
  bucket: 'completed',
};
const started: StandupTaskSummary = {
  taskId: 't-2',
  title: 'Refactor v2 endpoints',
  status: 'in_progress',
  updatedAt: '2026-05-08T11:30:00.000Z',
  bucket: 'started_or_updated',
};
const blocked: StandupTaskSummary = {
  taskId: 't-3',
  title: 'Migrate legacy DB schema',
  status: 'in_progress',
  updatedAt: '2026-05-08T09:15:00.000Z',
  bucket: 'blocked_or_stale',
};

describe('StandupService (issue 13 — advanced feature C)', () => {
  it('passes the versioned system prompt + JSON-fenced user message to llm.chat', async () => {
    const llm = new FakeLlm('## report');
    const svc = new StandupService(llm as unknown as LlmClient);
    await svc.generate({
      tasks: [completed, started, blocked],
      generatedAt: '2026-05-08T13:00:00.000Z',
    });
    expect(llm.lastCall).not.toBeNull();
    expect(llm.lastCall?.system).toContain('TurboVets');
    expect(llm.lastCall?.system).toContain('Completed in the last 24 hours');
    expect(llm.lastCall?.messages).toHaveLength(1);
    expect(llm.lastCall?.messages[0].role).toBe('user');
    expect(llm.lastCall?.messages[0].content).toContain('[STANDUP_JSON]');
    expect(llm.lastCall?.messages[0].content).toContain('Fix OAuth redirect bug');
    expect(llm.lastCall?.messages[0].content).toContain('"bucket":"completed"');
  });

  it('returns the LLM markdown verbatim', async () => {
    const llm = new FakeLlm(
      '## Completed in the last 24 hours\n1 task completed.\n- Fix OAuth redirect bug\n',
    );
    const svc = new StandupService(llm as unknown as LlmClient);
    const out = await svc.generate({
      tasks: [completed],
      generatedAt: '2026-05-08T13:00:00.000Z',
    });
    expect(out).toBe(
      '## Completed in the last 24 hours\n1 task completed.\n- Fix OAuth redirect bug\n',
    );
  });

  it('exposes the prompt version so audit rows can stamp it', () => {
    const svc = new StandupService({} as LlmClient);
    expect(svc.promptVersion).toBe(STANDUP_REPORT_PROMPT_VERSION);
  });

  it('handles a quiet 24h window (empty task list) without throwing', async () => {
    const llm = new FakeLlm('## quiet day\nNo activity.\n');
    const svc = new StandupService(llm as unknown as LlmClient);
    const out = await svc.generate({
      tasks: [],
      generatedAt: '2026-05-08T13:00:00.000Z',
    });
    expect(out).toContain('No activity.');
    // Empty payload still funnels through the LLM — markdown synthesis
    // is the model's job, not the service's.
    expect(llm.lastCall?.messages[0].content).toContain('"tasks":[]');
  });
});
