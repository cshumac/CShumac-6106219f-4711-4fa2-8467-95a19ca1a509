const { NxAppWebpackPlugin } = require('@nx/webpack/app-plugin');
const { join } = require('path');

module.exports = {
  output: {
    path: join(__dirname, '../../dist/apps/api'),
    clean: true,
    ...(process.env.NODE_ENV !== 'production' && {
      devtoolModuleFilenameTemplate: '[absolute-resource-path]',
    }),
  },
  plugins: [
    new NxAppWebpackPlugin({
      target: 'node',
      compiler: 'tsc',
      main: './src/main.ts',
      tsConfig: './tsconfig.app.json',
      assets: ['./src/assets'],
      optimization: false,
      outputHashing: 'none',
      generatePackageJson: true,
      sourceMap: true,
      // Issue 05a — emit run-seed.js alongside main.js so the
      // `nx run api:seed` target can execute the standalone
      // entrypoint that bootstraps a Nest application context.
      additionalEntryPoints: [
        { entryName: 'run-seed', entryPath: './src/seed/run-seed.ts' },
      ],
    }),
  ],
};
