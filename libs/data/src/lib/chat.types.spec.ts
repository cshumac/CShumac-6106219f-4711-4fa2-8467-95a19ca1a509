// `@Type(() => ChatAskHistoryTurn)` on `ChatAskRequest.history` reads
// reflection metadata at module-load time. The Nest runtime polyfills
// it; tests that import this DTO directly must do the same.
import 'reflect-metadata';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import {
  CHAT_MESSAGE_ROLES,
  type ChatAskResponse,
  ChatAskRequest,
  type ChatHistoryPage,
  ChatHistoryQuery,
  type ChatMessage,
  type ChatMessageRole,
  isChatMessageRole,
  type TaskRef,
} from './chat.types';

describe('chat.types', () => {
  describe('CHAT_MESSAGE_ROLES enum', () => {
    it('declares the canonical chat message roles in stable order', () => {
      expect([...CHAT_MESSAGE_ROLES]).toEqual(['user', 'assistant']);
    });

    it.each([...CHAT_MESSAGE_ROLES] as readonly string[])(
      'isChatMessageRole accepts canonical %p',
      (role) => {
        expect(isChatMessageRole(role)).toBe(true);
      },
    );

    it.each([
      ['system role rejected', 'system'],
      ['empty string', ''],
      ['null', null],
      ['number', 1],
    ])('isChatMessageRole rejects %s (%p)', (_label, value) => {
      expect(isChatMessageRole(value)).toBe(false);
    });
  });

  describe('ChatMessage shape', () => {
    it('shapes a user row with sources=null (user turns never carry citations) and an orgId', () => {
      const row: ChatMessage = {
        id: 'm-1',
        userId: 'u-1',
        orgId: 'org-a',
        role: 'user',
        content: 'What is on my plate?',
        sources: null,
        createdAt: new Date('2026-05-05T00:00:00Z'),
      };
      expect(row.role).toBe<ChatMessageRole>('user');
      expect(row.sources).toBeNull();
      expect(row.orgId).toBe('org-a');
    });

    it('shapes an assistant row with sources=TaskRef[] and an orgId', () => {
      const sources: TaskRef[] = [
        { taskId: 't-1', title: 'Fix login', snippet: 'redirect bug' },
      ];
      const row: ChatMessage = {
        id: 'm-2',
        userId: 'u-1',
        orgId: 'org-a',
        role: 'assistant',
        content: 'You have task t-1.',
        sources,
        createdAt: new Date(),
      };
      expect(row.sources).toBe(sources);
      expect(row.sources?.[0].taskId).toBe('t-1');
      expect(row.orgId).toBe('org-a');
    });
  });

  describe('TaskRef shape — only {taskId, title, snippet}, no foreign-org metadata', () => {
    it('a TaskRef carries exactly the three citation fields', () => {
      const ref: TaskRef = {
        taskId: 't-1',
        title: 'Fix login redirect',
        snippet: 'Users redirected to /home...',
      };
      const keys = Object.keys(ref).sort();
      expect(keys).toEqual(['snippet', 'taskId', 'title']);
    });
  });

  describe('ChatAskRequest validation', () => {
    it('accepts a normal short message', async () => {
      const dto = plainToInstance(ChatAskRequest, { message: 'hi' });
      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    });

    it('rejects an empty string (MinLength 1)', async () => {
      const dto = plainToInstance(ChatAskRequest, { message: '' });
      const errors = await validate(dto);
      expect(errors.map((e) => e.property)).toContain('message');
    });

    it('rejects a missing message (required field)', async () => {
      const dto = plainToInstance(ChatAskRequest, {});
      const errors = await validate(dto);
      expect(errors.map((e) => e.property)).toContain('message');
    });

    it('rejects messages longer than 2000 chars (input boundary cap)', async () => {
      const dto = plainToInstance(ChatAskRequest, {
        message: 'x'.repeat(2001),
      });
      const errors = await validate(dto);
      expect(errors.map((e) => e.property)).toContain('message');
    });

    it('accepts exactly 2000 chars (boundary inclusive)', async () => {
      const dto = plainToInstance(ChatAskRequest, {
        message: 'x'.repeat(2000),
      });
      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    });

    it('rejects non-string message types', async () => {
      const dto = plainToInstance(ChatAskRequest, { message: 42 });
      const errors = await validate(dto);
      expect(errors.map((e) => e.property)).toContain('message');
    });
  });

  describe('ChatAskResponse shape', () => {
    it('describes a JSON envelope with answer + sources', () => {
      const resp: ChatAskResponse = {
        answer: 'Stub answer',
        sources: [{ taskId: 't-1', title: 'A', snippet: 'b' }],
      };
      expect(typeof resp.answer).toBe('string');
      expect(Array.isArray(resp.sources)).toBe(true);
    });
  });

  describe('ChatHistoryQuery validation', () => {
    it('accepts an empty querystring (every filter optional → server default)', async () => {
      const dto = plainToInstance(ChatHistoryQuery, {});
      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    });

    it('coerces limit from a string querystring value', async () => {
      const dto = plainToInstance(ChatHistoryQuery, { limit: '20' });
      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
      expect(dto.limit).toBe(20);
    });

    it('clamps limit=0 UP to 1 (REQ-AI-ENDPOINT-002 floor)', async () => {
      const dto = plainToInstance(ChatHistoryQuery, { limit: '0' });
      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
      expect(dto.limit).toBe(1);
    });

    it('clamps a negative limit UP to 1', async () => {
      const dto = plainToInstance(ChatHistoryQuery, { limit: '-5' });
      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
      expect(dto.limit).toBe(1);
    });

    it('clamps limit=101 DOWN to 100 (REQ-AI-ENDPOINT-002 cap)', async () => {
      const dto = plainToInstance(ChatHistoryQuery, { limit: '101' });
      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
      expect(dto.limit).toBe(100);
    });

    it('clamps a very large limit DOWN to 100', async () => {
      const dto = plainToInstance(ChatHistoryQuery, { limit: '999999' });
      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
      expect(dto.limit).toBe(100);
    });

    it('passes a valid in-range limit through unchanged', async () => {
      const dto = plainToInstance(ChatHistoryQuery, { limit: '37' });
      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
      expect(dto.limit).toBe(37);
    });

    it('accepts limit=1 and limit=100 (boundaries inclusive)', async () => {
      const lo = plainToInstance(ChatHistoryQuery, { limit: '1' });
      expect(await validate(lo)).toHaveLength(0);
      expect(lo.limit).toBe(1);
      const hi = plainToInstance(ChatHistoryQuery, { limit: '100' });
      expect(await validate(hi)).toHaveLength(0);
      expect(hi.limit).toBe(100);
    });

    it('rejects a non-numeric limit (validation 400)', async () => {
      const dto = plainToInstance(ChatHistoryQuery, { limit: 'abc' });
      const errors = await validate(dto);
      expect(errors.map((e) => e.property)).toContain('limit');
    });

    it('rejects a non-integer numeric limit (e.g. 50.5) — clamping does not silently truncate', async () => {
      const dto = plainToInstance(ChatHistoryQuery, { limit: '50.5' });
      const errors = await validate(dto);
      expect(errors.map((e) => e.property)).toContain('limit');
    });

    it('accepts an opaque before cursor (base64-encoded compound cursor)', async () => {
      const dto = plainToInstance(ChatHistoryQuery, {
        before: 'eyJ0cyI6IjIwMjYtMDUtMDVUMDA6MDA6MDAuMDAwWiIsImlkIjoibS0xIn0',
      });
      const errors = await validate(dto);
      expect(errors).toHaveLength(0);
    });

    it('rejects an empty-string before cursor', async () => {
      const dto = plainToInstance(ChatHistoryQuery, { before: '' });
      const errors = await validate(dto);
      expect(errors.map((e) => e.property)).toContain('before');
    });

    it('rejects an over-length before cursor (caps at 512 chars to defend against query-string abuse)', async () => {
      const dto = plainToInstance(ChatHistoryQuery, {
        before: 'x'.repeat(513),
      });
      const errors = await validate(dto);
      expect(errors.map((e) => e.property)).toContain('before');
    });
  });

  describe('ChatHistoryPage shape', () => {
    it('describes a paginated response with rows[], nextCursor, limit', () => {
      const page: ChatHistoryPage = {
        rows: [],
        nextCursor: null,
        limit: 20,
      };
      expect(Array.isArray(page.rows)).toBe(true);
      expect(page.nextCursor).toBeNull();
      expect(page.limit).toBe(20);
    });
  });
});
