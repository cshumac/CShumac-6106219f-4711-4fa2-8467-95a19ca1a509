module.exports = {
  displayName: 'ai',
  preset: '../../jest.preset.js',
  testEnvironment: 'node',
  transform: {
    '^.+\\.[tj]s$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.spec.json' }],
  },
  moduleFileExtensions: ['ts', 'js', 'html'],
  coverageDirectory: '../../coverage/libs/ai',
  // Required by libs/data's class-validator-decorated DTOs (chat.types,
  // categorize.types) that load when libs/ai imports runtime values from
  // @turbo-vets-init/data. Without this polyfill the @Type / @Is*
  // decorators throw at module-load time. Mirrors the per-spec
  // `import 'reflect-metadata'` pattern in libs/data and apps/api.
  setupFiles: ['reflect-metadata'],
};
