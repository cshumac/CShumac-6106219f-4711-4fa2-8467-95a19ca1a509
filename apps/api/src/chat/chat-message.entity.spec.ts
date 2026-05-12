import { getMetadataArgsStorage } from 'typeorm';
import { ChatMessageEntity } from './chat-message.entity';

describe('ChatMessageEntity', () => {
  it('maps to the chat_messages table', () => {
    const tables = getMetadataArgsStorage().tables.filter(
      (t) => t.target === ChatMessageEntity,
    );
    expect(tables).toHaveLength(1);
    expect(tables[0].name).toBe('chat_messages');
  });

  it('declares the expected columns: id, userId, orgId, role, content, sources, createdAt', () => {
    const cols = getMetadataArgsStorage()
      .columns.filter((c) => c.target === ChatMessageEntity)
      .map((c) => c.propertyName);
    expect(cols).toEqual(
      expect.arrayContaining([
        'id',
        'userId',
        'orgId',
        'role',
        'content',
        'sources',
        'createdAt',
      ]),
    );
  });

  it('orgId column maps to org_id (snake_case) and is indexed for history-scope queries', () => {
    const col = getMetadataArgsStorage().columns.find(
      (c) => c.target === ChatMessageEntity && c.propertyName === 'orgId',
    );
    expect(col?.options.name).toBe('org_id');
    const indices = getMetadataArgsStorage().indices.filter(
      (idx) => idx.target === ChatMessageEntity,
    );
    const onOrgId = indices.find((idx) => {
      const cols = idx.columns;
      if (typeof cols === 'function') return false;
      const arr = Array.isArray(cols) ? cols : [];
      return arr.includes('orgId');
    });
    expect(onOrgId).toBeDefined();
  });

  it('id is a uuid primary key', () => {
    const id = getMetadataArgsStorage().columns.find(
      (c) => c.target === ChatMessageEntity && c.propertyName === 'id',
    );
    expect(id?.options.primary).toBe(true);
    expect(id?.mode).toBe('regular');
  });

  it('userId column maps to user_id (snake_case at the DB layer)', () => {
    const col = getMetadataArgsStorage().columns.find(
      (c) => c.target === ChatMessageEntity && c.propertyName === 'userId',
    );
    expect(col?.options.name).toBe('user_id');
  });

  it('content is a text column (no implicit length cap from varchar)', () => {
    const col = getMetadataArgsStorage().columns.find(
      (c) => c.target === ChatMessageEntity && c.propertyName === 'content',
    );
    expect(col?.options.type).toBe('text');
  });

  it('sources column is simple-json (TaskRef[] or null)', () => {
    const col = getMetadataArgsStorage().columns.find(
      (c) => c.target === ChatMessageEntity && c.propertyName === 'sources',
    );
    expect(col?.options.type).toBe('simple-json');
    expect(col?.options.nullable).toBe(true);
  });

  it('userId is indexed (history queries scope by user)', () => {
    const indices = getMetadataArgsStorage().indices.filter(
      (idx) => idx.target === ChatMessageEntity,
    );
    const onUserId = indices.find((idx) => {
      const cols = idx.columns;
      if (typeof cols === 'function') return false;
      const arr = Array.isArray(cols) ? cols : [];
      return arr.includes('userId');
    });
    expect(onUserId).toBeDefined();
  });
});
