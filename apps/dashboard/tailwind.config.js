const { createGlobPatternsForDependencies } = require('@nx/angular/tailwind');
const { join } = require('path');

/** @type {import('tailwindcss').Config} */
module.exports = {
  darkMode: 'class',
  content: [
    join(__dirname, 'src/**/!(*.stories|*.spec).{ts,html}'),
    ...createGlobPatternsForDependencies(__dirname),
  ],
  theme: {
    extend: {
      // Card radius capped at 8px per docs/claude-design-handoff-brief.md.
      // The .tv-card utility uses rounded-lg (which IS 8px in default
      // Tailwind), but we keep the alias so downstream issues can use
      // `rounded-card` to express intent.
      borderRadius: {
        card: 'var(--tv-radius-card)',
      },
    },
  },
  plugins: [],
};
