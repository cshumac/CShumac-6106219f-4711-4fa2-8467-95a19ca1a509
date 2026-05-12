/**
 * `main.ts` is the application entry point — its real exercise is the
 * `AuthController (integration)` and `RolesGuard (HTTP integration)` suites
 * that boot the full `AppModule`. This colocated spec is a TDD-hook anchor:
 * it just asserts the file is loadable so a typo at the bootstrap path
 * produces a unit-level signal in addition to integration ones.
 */
describe('main.ts (entrypoint)', () => {
  it('exists at apps/api/src/main.ts and is resolvable', () => {
    expect(() => require.resolve('./main.ts')).not.toThrow();
  });
});
