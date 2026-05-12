import { validate } from 'class-validator';
import { plainToInstance } from 'class-transformer';
import {
  CreateTaskDto,
  MAX_SEARCH_Q_LENGTH,
  MAX_TASK_DESCRIPTION_LENGTH,
  type Task,
  TASK_PRIORITIES,
  TASK_SEARCH_MODES,
  TASK_STATUSES,
  type TaskPriority,
  type TaskSearchMode,
  type TaskSearchResult,
  TaskSearchQuery,
  type TaskStatus,
  UpdateTaskDto,
  isTaskPriority,
  isTaskSearchMode,
  isTaskStatus,
} from './task.types';

describe('task.types', () => {
  describe('TASK_STATUSES / TASK_PRIORITIES enums', () => {
    it('declares the canonical task statuses in stable order', () => {
      expect([...TASK_STATUSES]).toEqual(['todo', 'in_progress', 'done']);
    });

    it('declares the canonical task priorities in stable order', () => {
      expect([...TASK_PRIORITIES]).toEqual(['low', 'medium', 'high']);
    });

    it.each([...TASK_STATUSES] as readonly string[])(
      'isTaskStatus accepts canonical %p',
      (s) => {
        expect(isTaskStatus(s)).toBe(true);
      },
    );

    it.each([
      ['unknown status', 'archived'],
      ['empty string', ''],
      ['null', null],
      ['undefined', undefined],
    ])('isTaskStatus rejects %s (%p)', (_label, value) => {
      expect(isTaskStatus(value)).toBe(false);
    });

    it.each([...TASK_PRIORITIES] as readonly string[])(
      'isTaskPriority accepts canonical %p',
      (p) => {
        expect(isTaskPriority(p)).toBe(true);
      },
    );

    it.each([
      ['unknown priority', 'urgent'],
      ['empty string', ''],
      ['null', null],
      ['undefined', undefined],
    ])('isTaskPriority rejects %s (%p)', (_label, value) => {
      expect(isTaskPriority(value)).toBe(false);
    });
  });

  describe('Task shape', () => {
    it('shapes a task with all required fields including orgId, createdById, status', () => {
      const task: Task = {
        id: 't-1',
        title: 'Fix OAuth redirect bug',
        description: null,
        category: null,
        priority: null,
        tags: [],
        estimatedEffort: null,
        status: 'todo',
        assigneeId: null,
        orgId: 'org-a',
        createdById: 'u-1',
        createdAt: new Date('2026-05-04T00:00:00Z'),
        updatedAt: new Date('2026-05-04T00:00:00Z'),
      };
      expect(task.orgId).toBe('org-a');
      expect(task.createdById).toBe('u-1');
      expect(task.status).toBe<TaskStatus>('todo');
    });

    it('allows priority to be set to a TaskPriority union value', () => {
      const task: Task = {
        id: 't-2',
        title: 'Bump auth dep',
        description: 'Patch CVE',
        category: 'security',
        priority: 'high',
        tags: ['backend', 'urgent'],
        estimatedEffort: 4,
        status: 'in_progress',
        assigneeId: 'u-1',
        orgId: 'org-a',
        createdById: 'u-1',
        createdAt: new Date(),
        updatedAt: new Date(),
      };
      expect(task.priority).toBe<TaskPriority>('high');
      expect(task.tags).toEqual(['backend', 'urgent']);
    });
  });

  describe('CreateTaskDto validation', () => {
    it('accepts a minimal valid body with only title', async () => {
      const dto = plainToInstance(CreateTaskDto, { title: 'A task' });
      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    });

    it('accepts a full valid body (title, description, status, priority, tags, estimatedEffort, assigneeId, category)', async () => {
      const dto = plainToInstance(CreateTaskDto, {
        title: 'Bigger task',
        description: 'Details here',
        status: 'in_progress',
        priority: 'medium',
        tags: ['x', 'y'],
        estimatedEffort: 8,
        assigneeId: 'u-2',
        category: 'security',
      });
      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    });

    it('rejects missing title (REQUIRED) with an error on the title property', async () => {
      const dto = plainToInstance(CreateTaskDto, { description: 'no title' });
      const errors = await validate(dto);
      expect(errors.map((e) => e.property)).toContain('title');
    });

    it('rejects empty-string title (must have minimum length)', async () => {
      const dto = plainToInstance(CreateTaskDto, { title: '' });
      const errors = await validate(dto);
      expect(errors.map((e) => e.property)).toContain('title');
    });

    it('rejects an unknown status (must be one of TASK_STATUSES)', async () => {
      const dto = plainToInstance(CreateTaskDto, {
        title: 'X',
        status: 'archived',
      });
      const errors = await validate(dto);
      expect(errors.map((e) => e.property)).toContain('status');
    });

    it('rejects an unknown priority (must be one of TASK_PRIORITIES)', async () => {
      const dto = plainToInstance(CreateTaskDto, {
        title: 'X',
        priority: 'urgent',
      });
      const errors = await validate(dto);
      expect(errors.map((e) => e.property)).toContain('priority');
    });

    it('does NOT declare orgId as a permitted field — body-injection defense lives in the DTO surface', () => {
      const dto = new CreateTaskDto();
      // The DTO must not surface an orgId property (server forces from JWT).
      expect(Object.prototype.hasOwnProperty.call(dto, 'orgId')).toBe(false);
      // And it cannot be one of the keys class-validator treats as a validated field — i.e.
      // when whitelist:true is applied, orgId in the body is stripped because it is not a
      // declared property.
      const dtoKeys = Object.keys(new CreateTaskDto());
      expect(dtoKeys).not.toContain('orgId');
    });

    // REC2-10 fresh-claude low #9 closure — without an explicit
    // `@MaxLength` on `description`, a 30KB body would be rejected only by
    // the 16KB express body-parser cap (bare 413). The field-level cap
    // surfaces a clean 400 from `ValidationPipe` instead, and keeps the
    // 16KB parser cap as the second-line backstop.
    it(`accepts description at exactly the ${MAX_TASK_DESCRIPTION_LENGTH}-char cap`, async () => {
      const dto = plainToInstance(CreateTaskDto, {
        title: 'X',
        description: 'a'.repeat(MAX_TASK_DESCRIPTION_LENGTH),
      });
      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    });

    it(`rejects description longer than the ${MAX_TASK_DESCRIPTION_LENGTH}-char cap (REC2-10 low #9)`, async () => {
      const dto = plainToInstance(CreateTaskDto, {
        title: 'X',
        description: 'a'.repeat(MAX_TASK_DESCRIPTION_LENGTH + 1),
      });
      const errors = await validate(dto);
      expect(errors.map((e) => e.property)).toContain('description');
    });

    it('exports MAX_TASK_DESCRIPTION_LENGTH = 15000 (single source of truth, sits below the 16KB body-parser cap)', () => {
      expect(typeof MAX_TASK_DESCRIPTION_LENGTH).toBe('number');
      expect(MAX_TASK_DESCRIPTION_LENGTH).toBe(15000);
    });
  });

  describe('TASK_SEARCH_MODES + isTaskSearchMode', () => {
    it('declares the canonical search modes in stable order', () => {
      expect([...TASK_SEARCH_MODES]).toEqual(['keyword', 'semantic']);
    });

    it.each([...TASK_SEARCH_MODES] as readonly string[])(
      'isTaskSearchMode accepts canonical %p',
      (m) => {
        expect(isTaskSearchMode(m)).toBe(true);
      },
    );

    it.each([
      ['unknown mode', 'fuzzy'],
      ['empty string', ''],
      ['null', null],
      ['undefined', undefined],
    ])('isTaskSearchMode rejects %s (%p)', (_label, value) => {
      expect(isTaskSearchMode(value)).toBe(false);
    });
  });

  describe('TaskSearchQuery validation', () => {
    it('accepts a minimal valid querystring with just q', async () => {
      const dto = plainToInstance(TaskSearchQuery, { q: 'auth' });
      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    });

    it('accepts q + mode=keyword', async () => {
      const dto = plainToInstance(TaskSearchQuery, { q: 'auth', mode: 'keyword' });
      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    });

    it('accepts q + mode=semantic', async () => {
      const dto = plainToInstance(TaskSearchQuery, { q: 'auth', mode: 'semantic' });
      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    });

    it('rejects empty-string q', async () => {
      const dto = plainToInstance(TaskSearchQuery, { q: '' });
      const errors = await validate(dto);
      expect(errors.map((e) => e.property)).toContain('q');
    });

    it('rejects an unknown mode', async () => {
      const dto = plainToInstance(TaskSearchQuery, { q: 'x', mode: 'fuzzy' });
      const errors = await validate(dto);
      expect(errors.map((e) => e.property)).toContain('mode');
    });

    it(`rejects q longer than the ${MAX_SEARCH_Q_LENGTH}-char cap (mirrors chat-input boundary)`, async () => {
      const dto = plainToInstance(TaskSearchQuery, {
        q: 'a'.repeat(MAX_SEARCH_Q_LENGTH + 1),
      });
      const errors = await validate(dto);
      expect(errors.map((e) => e.property)).toContain('q');
    });

    it(`accepts q at exactly the ${MAX_SEARCH_Q_LENGTH}-char cap`, async () => {
      const dto = plainToInstance(TaskSearchQuery, {
        q: 'a'.repeat(MAX_SEARCH_Q_LENGTH),
      });
      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    });

    it('exports MAX_SEARCH_Q_LENGTH as the canonical numeric cap (single source of truth for DTO + controller)', () => {
      expect(typeof MAX_SEARCH_Q_LENGTH).toBe('number');
      expect(MAX_SEARCH_Q_LENGTH).toBe(2000);
    });
  });

  describe('TaskSearchResult shape', () => {
    it('extends Task with score: number and mode: TaskSearchMode', () => {
      const result: TaskSearchResult = {
        id: 't-r-1',
        title: 'Fix OAuth redirect bug',
        description: null,
        category: null,
        priority: null,
        tags: [],
        estimatedEffort: null,
        status: 'todo',
        assigneeId: null,
        orgId: 'org-a',
        createdById: 'u-1',
        createdAt: new Date('2026-05-04T00:00:00Z'),
        updatedAt: new Date('2026-05-04T00:00:00Z'),
        score: 0.873,
        mode: 'semantic',
      };
      expect(result.score).toBe(0.873);
      expect(result.mode).toBe<TaskSearchMode>('semantic');
      // type-level: a TaskSearchResult is also a Task
      const asTask: Task = result;
      expect(asTask.id).toBe('t-r-1');
    });

    it('keyword mode results carry a numeric score (deterministic, e.g. 1)', () => {
      const result: TaskSearchResult = {
        id: 't-r-2',
        title: 'Bump auth dep',
        description: 'Patch CVE',
        category: 'security',
        priority: 'high',
        tags: [],
        estimatedEffort: 4,
        status: 'todo',
        assigneeId: null,
        orgId: 'org-a',
        createdById: 'u-1',
        createdAt: new Date(),
        updatedAt: new Date(),
        score: 1,
        mode: 'keyword',
      };
      expect(result.mode).toBe<TaskSearchMode>('keyword');
      expect(typeof result.score).toBe('number');
    });
  });

  describe('UpdateTaskDto validation', () => {
    it('accepts an empty body (every field optional on PUT)', async () => {
      const dto = plainToInstance(UpdateTaskDto, {});
      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    });

    it('accepts a partial update (only title)', async () => {
      const dto = plainToInstance(UpdateTaskDto, { title: 'Renamed' });
      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    });

    it('rejects an unknown status on update', async () => {
      const dto = plainToInstance(UpdateTaskDto, { status: 'archived' });
      const errors = await validate(dto);
      expect(errors.map((e) => e.property)).toContain('status');
    });

    it('does NOT declare orgId as a permitted field on update either', () => {
      const dto = new UpdateTaskDto();
      expect(Object.prototype.hasOwnProperty.call(dto, 'orgId')).toBe(false);
    });

    // REC2-10 fresh-claude low #9 closure — UpdateTaskDto mirrors
    // CreateTaskDto so PUT /tasks/:id can't sidestep the description cap.
    it(`accepts description at exactly the ${MAX_TASK_DESCRIPTION_LENGTH}-char cap on update`, async () => {
      const dto = plainToInstance(UpdateTaskDto, {
        description: 'a'.repeat(MAX_TASK_DESCRIPTION_LENGTH),
      });
      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    });

    it(`rejects description longer than the ${MAX_TASK_DESCRIPTION_LENGTH}-char cap on update (REC2-10 low #9)`, async () => {
      const dto = plainToInstance(UpdateTaskDto, {
        description: 'a'.repeat(MAX_TASK_DESCRIPTION_LENGTH + 1),
      });
      const errors = await validate(dto);
      expect(errors.map((e) => e.property)).toContain('description');
    });
  });
});
