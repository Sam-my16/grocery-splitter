# Cuentas Claras

Buildless static PWA (vanilla HTML/CSS/JS ES modules) on GitHub Pages, data in Supabase.

## Web platform best practices

For any change to HTML, CSS or client-side JavaScript (UI, layout, forms, accessibility,
dark mode, performance, security), use the `modern-web-guidance` skill in
`.claude/skills/modern-web-guidance/` **before** writing code: search for the relevant guide,
retrieve it, and follow it, including its fallbacks for features that are not Baseline Widely
available. It does not apply to SQL, CI or test-only changes.

This app is buildless: no bundler, no framework. Third-party browser code is self-hosted in
`vendor/` (refresh with `npm run vendor`), not loaded from a CDN.

## Working on the app

- `npm test` (unit, money rules in `js/core.js`) and `npm run test:ui` (Playwright, mocked
  Supabase) must pass. Keep money logic pure and tested in `js/core.js`.
- When a cached asset changes, bump `?v=` in `index.html` and `CACHE_NAME` in `sw.js`.
- Database changes go in a new file under `migrations/` and must run on Supabase **before**
  the app version that needs them reaches `main` (GitHub Pages deploys `main`).
- Never hard-delete data: rows are soft-deleted with `deleted_at`.
