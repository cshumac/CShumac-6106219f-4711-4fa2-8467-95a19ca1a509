import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import {
  CHAT_INTENTS,
  ChatIntentRequest,
  ChatTaskDeleteDraft,
  ChatTaskDraft,
  ChatTaskUpdateChanges,
  ChatTaskUpdateDraft,
  ConfirmCreateTaskRequest,
  ConfirmDeleteTaskRequest,
  ConfirmUpdateTaskRequest,
  MAX_CHAT_DRAFT_CATEGORY_LENGTH,
  MAX_CHAT_DRAFT_TAGS,
  MAX_CHAT_DRAFT_TAG_LENGTH,
  MAX_CHAT_DRAFT_TITLE_LENGTH,
} from './chat-intent.types';

describe('ChatIntent contract (issue 14)', () => {
  it('locks the intent vocabulary to conversational CRUD + query', () => {
    expect(CHAT_INTENTS).toEqual([
      'create_task',
      'update_task',
      'delete_task',
      'query',
    ]);
  });

  it('exposes draft caps that the controller + libs/ai schema both pin against', () => {
    expect(MAX_CHAT_DRAFT_TAGS).toBe(6);
    expect(MAX_CHAT_DRAFT_TAG_LENGTH).toBe(32);
    expect(MAX_CHAT_DRAFT_CATEGORY_LENGTH).toBe(64);
    expect(MAX_CHAT_DRAFT_TITLE_LENGTH).toBe(200);
  });
});

describe('ChatTaskUpdateDraft validation (round-tripped from /chat/intent -> /chat/confirm-update)', () => {
  it('accepts a concrete taskId plus at least one UpdateTaskDto field', () => {
    const draft = plainToInstance(ChatTaskUpdateDraft, {
      taskId: 'task-123',
      changes: {
        title: 'Fix the SSL cert today',
        status: 'in_progress',
      },
    });
    expect(validateSync(draft)).toHaveLength(0);
  });

  it('accepts a null allowed update value so clients can clear nullable task fields', () => {
    const changes = plainToInstance(ChatTaskUpdateChanges, {
      description: null,
    });
    expect(validateSync(changes)).toHaveLength(0);
  });

  it('rejects changes with no allowed update fields', () => {
    const changes = plainToInstance(ChatTaskUpdateChanges, {});
    const errs = validateSync(changes);
    expect(errs.length).toBeGreaterThan(0);
  });

  it('rejects an update draft when taskId is missing', () => {
    const draft = plainToInstance(ChatTaskUpdateDraft, {
      changes: { title: 'Fix it' },
    });
    const errs = validateSync(draft);
    expect(errs.find((e) => e.property === 'taskId')).toBeDefined();
  });

  it('rejects unknown status values', () => {
    const draft = plainToInstance(ChatTaskUpdateDraft, {
      taskId: 'task-123',
      changes: { status: 'blocked' },
    });
    const errs = validateSync(draft);
    expect(errs.find((e) => e.property === 'changes')).toBeDefined();
  });
});

describe('ChatTaskDeleteDraft validation (round-tripped from /chat/intent -> /chat/confirm-delete)', () => {
  it('accepts a concrete taskId', () => {
    const draft = plainToInstance(ChatTaskDeleteDraft, { taskId: 'task-123' });
    expect(validateSync(draft)).toHaveLength(0);
  });

  it('rejects a missing taskId', () => {
    const draft = plainToInstance(ChatTaskDeleteDraft, {});
    const errs = validateSync(draft);
    expect(errs.find((e) => e.property === 'taskId')).toBeDefined();
  });
});

describe('ChatTaskDraft validation (round-tripped from /chat/intent → /chat/confirm-create)', () => {
  it('accepts a fully-populated draft with the lowercase priority + numeric effort shape', () => {
    const draft = plainToInstance(ChatTaskDraft, {
      title: 'Fix the SSL cert',
      description: 'staging',
      category: 'Engineering',
      priority: 'high',
      tags: ['security', 'infra'],
      estimatedEffort: 2,
    });
    expect(validateSync(draft)).toHaveLength(0);
  });

  it('rejects an empty title (the draft must always carry one — the LLM is required to extract it)', () => {
    const draft = plainToInstance(ChatTaskDraft, { title: '' });
    const errs = validateSync(draft);
    expect(errs.length).toBeGreaterThan(0);
  });

  it('rejects a capitalized priority — TaskService.create expects lowercase', () => {
    const draft = plainToInstance(ChatTaskDraft, {
      title: 'X',
      priority: 'High',
    });
    const errs = validateSync(draft);
    expect(errs.find((e) => e.property === 'priority')).toBeDefined();
  });

  it('rejects more than MAX_CHAT_DRAFT_TAGS', () => {
    const draft = plainToInstance(ChatTaskDraft, {
      title: 'X',
      tags: Array.from(
        { length: MAX_CHAT_DRAFT_TAGS + 1 },
        (_, i) => `tag-${i}`,
      ),
    });
    const errs = validateSync(draft);
    expect(errs.find((e) => e.property === 'tags')).toBeDefined();
  });

  it('rejects a tag longer than MAX_CHAT_DRAFT_TAG_LENGTH', () => {
    const draft = plainToInstance(ChatTaskDraft, {
      title: 'X',
      tags: ['x'.repeat(MAX_CHAT_DRAFT_TAG_LENGTH + 1)],
    });
    const errs = validateSync(draft);
    expect(errs.find((e) => e.property === 'tags')).toBeDefined();
  });

  it('rejects a category > MAX_CHAT_DRAFT_CATEGORY_LENGTH', () => {
    const draft = plainToInstance(ChatTaskDraft, {
      title: 'X',
      category: 'C'.repeat(MAX_CHAT_DRAFT_CATEGORY_LENGTH + 1),
    });
    const errs = validateSync(draft);
    expect(errs.find((e) => e.property === 'category')).toBeDefined();
  });

  it('rejects a non-integer estimatedEffort', () => {
    const draft = plainToInstance(ChatTaskDraft, {
      title: 'X',
      estimatedEffort: 1.5,
    });
    const errs = validateSync(draft);
    expect(errs.find((e) => e.property === 'estimatedEffort')).toBeDefined();
  });

  it('rejects negative effort', () => {
    const draft = plainToInstance(ChatTaskDraft, {
      title: 'X',
      estimatedEffort: -1,
    });
    const errs = validateSync(draft);
    expect(errs.find((e) => e.property === 'estimatedEffort')).toBeDefined();
  });
});

describe('ChatIntentRequest validation (POST /chat/intent body)', () => {
  it('accepts a normal message', () => {
    const req = plainToInstance(ChatIntentRequest, {
      message: 'Create a task to fix the SSL cert',
    });
    expect(validateSync(req)).toHaveLength(0);
  });

  it('rejects an empty message', () => {
    const req = plainToInstance(ChatIntentRequest, { message: '' });
    expect(validateSync(req).length).toBeGreaterThan(0);
  });

  it('rejects a > 2000-char message (matches /chat/ask boundary)', () => {
    const req = plainToInstance(ChatIntentRequest, {
      message: 'x'.repeat(2001),
    });
    expect(validateSync(req).length).toBeGreaterThan(0);
  });
});

describe('ConfirmCreateTaskRequest validation (POST /chat/confirm-create body)', () => {
  it('accepts confirmation=true with a well-formed draft', () => {
    const body = plainToInstance(ConfirmCreateTaskRequest, {
      confirmation: true,
      draft: { title: 'Fix the SSL cert' },
    });
    const errs = validateSync(body);
    expect(errs).toHaveLength(0);
  });

  it('accepts confirmation=false structurally — server enforces the truthiness check, not the validator', () => {
    // Confirmation=false MUST be parsed cleanly so the controller can
    // emit the canonical 400 `{error:'confirmation_required'}` body. If
    // the validator rejected `confirmation:false` here, the controller
    // would surface a generic ValidationPipe 400 instead, breaking the
    // documented error contract.
    const body = plainToInstance(ConfirmCreateTaskRequest, {
      confirmation: false,
      draft: { title: 'X' },
    });
    expect(validateSync(body)).toHaveLength(0);
  });

  it('rejects a missing confirmation field (must be a boolean)', () => {
    const body = plainToInstance(ConfirmCreateTaskRequest, {
      draft: { title: 'X' },
    });
    const errs = validateSync(body);
    expect(errs.find((e) => e.property === 'confirmation')).toBeDefined();
  });

  it('rejects a non-boolean confirmation', () => {
    const body = plainToInstance(ConfirmCreateTaskRequest, {
      confirmation: 'true' as unknown as boolean,
      draft: { title: 'X' },
    });
    const errs = validateSync(body);
    expect(errs.find((e) => e.property === 'confirmation')).toBeDefined();
  });

  it('rejects a malformed nested draft (empty title)', () => {
    const body = plainToInstance(ConfirmCreateTaskRequest, {
      confirmation: true,
      draft: { title: '' },
    });
    const errs = validateSync(body);
    expect(errs.find((e) => e.property === 'draft')).toBeDefined();
  });

  it('rejects a missing draft (must be an object)', () => {
    const body = plainToInstance(ConfirmCreateTaskRequest, {
      confirmation: true,
    });
    const errs = validateSync(body);
    expect(errs.find((e) => e.property === 'draft')).toBeDefined();
  });
});

describe('ConfirmUpdateTaskRequest validation (POST /chat/confirm-update body)', () => {
  it('accepts confirmation=true with a well-formed update draft', () => {
    const body = plainToInstance(ConfirmUpdateTaskRequest, {
      confirmation: true,
      draft: { taskId: 'task-123', changes: { status: 'done' } },
    });
    expect(validateSync(body)).toHaveLength(0);
  });

  it('accepts confirmation=false structurally so the controller can emit confirmation_required', () => {
    const body = plainToInstance(ConfirmUpdateTaskRequest, {
      confirmation: false,
      draft: { taskId: 'task-123', changes: { title: 'Fix it' } },
    });
    expect(validateSync(body)).toHaveLength(0);
  });

  it('rejects an empty changes object', () => {
    const body = plainToInstance(ConfirmUpdateTaskRequest, {
      confirmation: true,
      draft: { taskId: 'task-123', changes: {} },
    });
    const errs = validateSync(body);
    expect(errs.find((e) => e.property === 'draft')).toBeDefined();
  });
});

describe('ConfirmDeleteTaskRequest validation (POST /chat/confirm-delete body)', () => {
  it('accepts confirmation=true with a concrete taskId', () => {
    const body = plainToInstance(ConfirmDeleteTaskRequest, {
      confirmation: true,
      draft: { taskId: 'task-123' },
    });
    expect(validateSync(body)).toHaveLength(0);
  });

  it('accepts confirmation=false structurally so the controller can emit confirmation_required', () => {
    const body = plainToInstance(ConfirmDeleteTaskRequest, {
      confirmation: false,
      draft: { taskId: 'task-123' },
    });
    expect(validateSync(body)).toHaveLength(0);
  });

  it('rejects a missing delete draft', () => {
    const body = plainToInstance(ConfirmDeleteTaskRequest, {
      confirmation: true,
    });
    const errs = validateSync(body);
    expect(errs.find((e) => e.property === 'draft')).toBeDefined();
  });
});
