export default {
  displayName: 'api-e2e',
  preset: '../../jest.preset.js',
  globalSetup: '<rootDir>/src/support/global-setup.ts',
  globalTeardown: '<rootDir>/src/support/global-teardown.ts',
  setupFiles: ['<rootDir>/src/support/test-setup.ts'],
  testEnvironment: 'node',
  transform: {
    '^.+\\.[tj]s$': [
      'ts-jest',
      {
        tsconfig: '<rootDir>/tsconfig.spec.json',
      },
    ],
  },
  moduleFileExtensions: ['ts', 'js', 'html'],
  coverageDirectory: '../../coverage/api-e2e',
  // Real-mode (LLM_USE_REAL=1) tolerances. Stub-mode runs complete in
  // <5s/test, so these are effectively no-ops there; they only matter
  // when the API is calling real OpenAI:
  //
  //  - testTimeout=60s leaves headroom for chained embed+chat calls
  //    plus the OpenAI SDK's default 2 retries with exponential
  //    backoff (~3s extra).
  //  - maxWorkers=1 keeps the per-second request rate predictable
  //    against the Tier 1 RPM cap (500 chat / 3000 embed). Parallel
  //    workers would coalesce LLM calls into bursts, risking 429s on
  //    free-tier transitions.
  testTimeout: 60_000,
  maxWorkers: 1,
};
