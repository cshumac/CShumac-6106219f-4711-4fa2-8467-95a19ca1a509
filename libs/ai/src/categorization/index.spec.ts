import * as Categorization from './index';

describe('libs/ai/categorization barrel', () => {
  it('re-exports CategorizationService', () => {
    expect(Categorization.CategorizationService).toBeDefined();
  });

  it('re-exports the Zod output schema', () => {
    expect(Categorization.CategorizationOutputSchema).toBeDefined();
  });
});
