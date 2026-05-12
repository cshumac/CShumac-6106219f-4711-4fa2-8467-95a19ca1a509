---
status: approved
project: TurboVets
owner: cshumac
last_updated: 2026-05-04
---

# UI Style Guide

## Hard rules

- **TailwindCSS only** for styling. No CSS-in-JS, no SCSS modules, no Tailwind UI premium components.
- **Angular CDK only** for two specific behaviors:
  - `@angular/cdk/overlay` — chat slide-out panel
  - `@angular/cdk/drag-drop` — task list reorder (Wave 5+, optional)
- **No Angular Material, no PrimeNG, no NG-Zorro.** All components are hand-built atomic Tailwind classes.
- **Standalone Angular components only** (no NgModules).

## Design tokens (Tailwind config)

Default Tailwind palette is fine — no need to extend. Dark mode uses Tailwind's class strategy (`darkMode: 'class'`) with the `dark` class applied to `<html>` by the dashboard theme service. If extending, do it once in `apps/dashboard/tailwind.config.js`:

```js
module.exports = {
  content: ['./src/**/*.{html,ts}'],
  theme: {
    extend: {
      colors: {
        // optional: brand colors here
      }
    }
  }
}
```

## Layout primitives

- Page container: `max-w-7xl mx-auto px-4 sm:px-6 lg:px-8`
- Card: `rounded-lg border border-gray-200 bg-white p-4 shadow-sm`
- Button (primary): `inline-flex items-center rounded-md bg-blue-600 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-500`
- Button (secondary): `inline-flex items-center rounded-md bg-white px-3 py-2 text-sm font-semibold text-gray-900 ring-1 ring-inset ring-gray-300 hover:bg-gray-50`
- Input: `block w-full rounded-md border-0 py-1.5 text-gray-900 shadow-sm ring-1 ring-inset ring-gray-300 placeholder:text-gray-400 focus:ring-2 focus:ring-inset focus:ring-blue-600 sm:text-sm`
- Form label: `block text-sm font-medium leading-6 text-gray-900`

## Chat UI conventions

- Slide-out panel via `cdk-overlay`, anchored bottom-right, 400px wide
- User messages: right-aligned, `bg-blue-600 text-white rounded-2xl rounded-br-sm px-3 py-2`
- Assistant messages: left-aligned, `bg-gray-100 text-gray-900 rounded-2xl rounded-bl-sm px-3 py-2`
- Streaming tokens: append to current assistant bubble; show a pulsing cursor `●` while streaming
- Source cards (after stream end): `<div class="mt-2 space-y-1">` of `<a class="block rounded border ... hover:bg-gray-50">{title}</a>`

## Categorization chip UI (issue 11)

- Suggestion chips: `inline-flex items-center rounded-full bg-blue-50 px-2 py-1 text-xs font-medium text-blue-700 ring-1 ring-inset ring-blue-200`
- Editable: chip becomes an inline input on click; commit on Enter or blur
- The committed value is the source of truth for form submission, not the suggestion

## Accessibility minimums

- All interactive elements have visible focus rings (Tailwind `focus:ring-2`)
- Form inputs have associated `<label>` (not just placeholder)
- Modal/overlay traps focus; Escape closes
- Color contrast: stick to Tailwind's default palette which meets WCAG AA at the 600/700 weights

## Theme behavior

- The app supports light and dark mode across login, shell, tasks, chat, audit, and insights.
- First visit follows `prefers-color-scheme`; a manual toggle persists as `tv_theme` in `localStorage`.
- The theme toggle appears on the login page and in the authenticated topbar.
- Dark surfaces stay operational and restrained: slate backgrounds, blue action accents, semantic status colors, and visible focus rings.

## What we are NOT building

- Charts (slip-class: polish)
- Animations beyond Tailwind transitions
- Custom font (system stack only)
