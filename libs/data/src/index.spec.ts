// `@Type` decorator on ChatAskRequest reads Reflect metadata at module
// load — the barrel re-export pulls that decorator in transitively.
import 'reflect-metadata';
import * as barrel from './index';

describe('libs/data barrel', () => {
  it('re-exports the canonical Role helpers', () => {
    expect(barrel).toHaveProperty('ROLES');
    expect(barrel).toHaveProperty('isRole');
  });

  it('re-exports the org/permission helpers (Issue 02)', () => {
    expect(barrel).toHaveProperty('PERMISSIONS');
    expect(barrel).toHaveProperty('isPermission');
    expect(barrel).toHaveProperty('ROLE_PERMISSIONS');
  });

  it('re-exports the audit types (Issue 04)', () => {
    expect(barrel).toHaveProperty('AUDIT_ACTIONS');
    expect(barrel).toHaveProperty('isAuditAction');
    expect(barrel).toHaveProperty('AuditLogQuery');
  });

  it('re-exports the chat types (Issue 07)', () => {
    expect(barrel).toHaveProperty('CHAT_MESSAGE_ROLES');
    expect(barrel).toHaveProperty('isChatMessageRole');
    expect(barrel).toHaveProperty('ChatAskRequest');
    expect(barrel).toHaveProperty('ChatHistoryQuery');
  });

  it('re-exports the standup types (Issue 13)', () => {
    expect(barrel).toHaveProperty('STANDUP_BUCKETS');
    expect(barrel).toHaveProperty('isStandupBucket');
  });
});
