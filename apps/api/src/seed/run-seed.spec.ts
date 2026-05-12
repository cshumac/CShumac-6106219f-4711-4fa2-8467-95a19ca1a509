/**
 * `run-seed.ts` is the standalone entrypoint executed by the
 * `nx run api:seed` target. Its real exercise is the demo-seed.spec.ts
 * suite plus the manual `nx run api:seed; nx run api:seed` idempotency
 * check called out in docs/issues/05a-deterministic-demo-seed-corpus.md.
 *
 * This colocated spec is a TDD-hook anchor mirroring `main.spec.ts`:
 * it just asserts the file is loadable so a typo at the bootstrap path
 * produces a unit-level signal.
 */
describe('run-seed.ts (api:seed entrypoint)', () => {
  it('exists at apps/api/src/seed/run-seed.ts and is resolvable', () => {
    expect(() => require.resolve('./run-seed.ts')).not.toThrow();
  });
});
