# JS Ascension

A JavaScript interview game: Next.js (App Router) and strict TypeScript, Postgres through Drizzle (Neon when
`DATABASE_URL` is set, otherwise PGlite in `data/pglite`), our own login with no open sign-up: accounts come from
`.env.local` or from an invite link the owner (`kratos`) makes.

@AGENTS.md

`npm run dev` (port 5180), `npm run check` before any commit. Schema changes: `npm run db:generate`, then
`npm run db:migrate`. Accounts: `npm run accounts:sync`. A hosted database also needs `-- --hosted`. Never run either against production without being asked.

## Branches and releases
Work on `develop`. `main` changes only through a pull request with CI green. Vercel deploys two branches: `main` is
production (https://js-ascension.vercel.app) and `develop` is a preview (https://js-summit.vercel.app) with its own copy
of the database. A preview build migrates that copy by itself (`vercel-build`); production is never migrated by a
build, so run `npm run db:migrate -- --hosted` before merging a schema change to `main` (the production build fails
if the database is behind).
Enable the hooks once per computer: `git config core.hooksPath .githooks`.

## Every screen size (required for any screen or component)
A UI change is not finished until it works on a phone (320 and 390 wide), a phone on its side (740x360), a tablet
upright and on its side (768x1024, 1024x768) and a desktop.

- No sideways page scroll at 320px. Only code may scroll, inside its own box.
- Touch screens (`pointer: coarse`): targets 44px or more, fields 16px or more, no keyboard hints, no autofocus that
  opens the keyboard.
- Tablets get their own layout: not a stretched phone, not a squeezed desktop. No lone card with a hole beside it.
- The primary action is reachable without hunting: on screen at short heights, full width in a card on phones.
- Sticky or fixed things must not cover content; respect `env(safe-area-inset-*)`. Use `dvh`, not `vh`.
- Measure, then look: run the screen check and read the screenshots. Full rules and the checker:
  `~/.claude/skills/web-design-craft/responsive.md`.

```bash
node ~/.claude/skills/web-design-craft/screen-check.mjs http://localhost:5180/ --shots /tmp/screens
```

That checks the sign-in page; drive the other screens from a script that imports `checkScreen`.

## Other rules
- Correct answers and clear explanations matter more than looks. Changes in `src/data/` need a fact-check, not only
  `npm run check`.
- Design rules: `docs/DESIGN.md`. Commits need reviewer stamps (`scripts/review-stamp.sh`).
- `data/game.db` stays only as the source for `npm run db:import`; never write to it. No other database files or test data in git.
