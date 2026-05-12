import * as standup from './index';

describe('libs/ai/standup barrel', () => {
  it('re-exports StandupService', () => {
    expect(typeof standup.StandupService).toBe('function');
  });
});
