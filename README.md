# JS Ascension

A gamified JavaScript interview trainer with an original soundtrack, boss fights and a world of colour and scenery for each character. Next.js and TypeScript, with accounts and progress in Postgres and a copy in your browser. Playing on your own computer needs no outside service and no API key.

Live: https://js-ascension.vercel.app (private accounts, no sign-up). Development preview: https://js-summit.vercel.app.

## Run it

Needs Node 24 (`nvm use`).

```bash
npm install
npm run dev        # then open http://localhost:5180
```

`npm run check` verifies every question, type-checks, lints, runs the tests and builds the app.

## Working on it

```bash
git config core.hooksPath .githooks
```

Every commit is blocked until the staged content has a recorded pass from the code reviewer (and the UI reviewer
when UI files change): `scripts/review-stamp.sh garrus PASS`. The hook also scans for secrets and runs `verify` and the tests.

## The game

| Screen | What it does |
|---|---|
| World | 8 regions, 29 topics. Stars per topic, a boss per region, a daily bounty and your Nemesis board. |
| Quest | A wrong pick explains why it is wrong and locks; you retry until you hit the right one. Then you get the concept and what to say in an interview. |
| Nemesis | Miss a question and you get two more from that topic right away, the same question again at the end, and the topic stays on your board until you have answered it cleanly twice for every miss. |
| Interview | Timed, no retries, no hints, balanced across topics, with a full review and a verdict. |
| Codex | String, Array, Map, Set, Weak* and Object members with runnable examples, traps, and a drill per type. |
| Forge | Coding-round challenges (polyfills, debounce, promises, ...) tested in your browser. |
| Hero | Pick one of six personas (look and colour world), four classes with perks (transmigrate between them any time), respawn a topic or region, reincarnate from level 5, trophies, save export / import / reset. |

## Accounts and the database

```bash
npm run accounts   # writes .env.local with one account per character and random passwords (once)
npm run dev        # starts the game, then sign in
```

There is no sign-up. Accounts are lines in `.env.local` (git ignores it): `JSA_ACCOUNT_<n>=username,password`.
Sign in with the username. The six personas are themed on game characters, with a profile and armory each (`src/data/personas.json`); an account named after one starts as it, and any account can pick another. Removing a line blocks
that sign-in but keeps its progress (a file with no account lines changes nothing). Passwords are stored hashed (scrypt), a session lasts 30 days,
and repeated wrong guesses are refused for a while.

**On your computer** (no `DATABASE_URL`), the database is Postgres running inside the game (PGlite), in `data/pglite`.
Accounts are read from `.env.local` when the game starts, so restart after a change. Only this computer can reach the game.
Stop the game before running any of the database commands below: the folder can be open only once.

**Hosted** (Neon Postgres on Vercel), set `DATABASE_URL` (pooled) and `DATABASE_URL_UNPOOLED` (direct). To run the commands
below against it from your computer, add both lines to `.env.local` by hand (`vercel env pull` would overwrite your account lines).
While they are there, `npm run dev` uses the hosted database too.

```bash
npm run db:migrate -- --hosted     # creates or updates the tables; run it before a deploy that changes them
npm run accounts:sync -- --hosted  # makes the accounts match .env.local; hosted passwords need 14+ characters
```

The browser copy of a save is stored per address, so the dev server always uses port 5180 and fails if it is busy.

### Progress from the old SQLite version

Earlier versions kept accounts and progress in `data/game.db`. Copy them across once:

```bash
npm run db:import
```

Run it before the first `npm run dev`: imported accounts keep their ids, so progress still held only in your browser
is picked up too. It never changes an existing account or replaces newer progress. Old password hashes are not copied to a hosted
database: run `npm run accounts:sync -- --hosted` afterwards.

The soundtrack is synthesised in the browser (`src/game/music.ts`): a theme for the map, quests, boss fights and interviews,
with layers that join as your combo grows. No audio files. Music, volume and sound effects are at the top of the screen.

Keys: `1`-`4` answer, `Enter` next, `Cmd/Ctrl+Enter` runs tests in the Forge.

## A good way to use it

1. Play one topic a day until it has three stars.
2. Clear the Nemesis board before starting something new.
3. Once a week, take a 40-question interview.
4. Do one Forge challenge without opening the solution, then explain it out loud.

## Add your own questions

Edit or add JSON in `src/data/`. The format is in `docs/AUTHORING.md`. Run `npm run verify`:
questions marked `"check": "output"` are executed in Node and fail if the marked answer is not what the code prints.

## How far to trust it

- Output questions, codex examples and Forge solutions are executed by the verifier.
- Concept questions and explanations were written and then reviewed by AI, not by a human expert. If one looks wrong, check MDN and fix the JSON.
- No bank contains every question an interviewer can ask. Use the Forge and explain answers out loud as well.

## Credits

Weapon icons come from [game-icons.net](https://game-icons.net) (CC BY 3.0) through `react-icons`. Character names belong
to their owners; this is a fan tribute for personal study, and no game artwork is included.
