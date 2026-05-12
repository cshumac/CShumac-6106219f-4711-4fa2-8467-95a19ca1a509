import * as barrel from './index';

describe('libs/ai intents barrel', () => {
  it('re-exports IntentService', () => {
    expect(barrel).toHaveProperty('IntentService');
  });

  it('re-exports CreateTaskIntentSchema', () => {
    expect(barrel).toHaveProperty('CreateTaskIntentSchema');
  });

  it('re-exports ChatTaskIntentSchema', () => {
    expect(barrel).toHaveProperty('ChatTaskIntentSchema');
  });
});
