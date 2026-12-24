# JS Ascension

A local, gamified JavaScript interview trainer with an original soundtrack, boss fights and a world of colour and scenery for each character. No outside service and no API key: accounts and progress live in a local SQLite file, with a copy in your browser.

## Run it

Needs Node 24 (`nvm use`).

```bash
npm install
npm run dev        # opens http://localhost:5180
```

`npm run check` verifies every question, runs the engine tests and builds the app.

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
| Hero | Four heroes with perks (transmigrate between them any time), respawn a topic or region, reincarnate from level 5, trophies, save export / import / reset. |

## Accounts and the database

```bash
npm run accounts   # writes .env.local with one easy account per character (once)
npm run dev        # starts the game and its database, then sign in
```

There is no sign-up. Accounts are lines in `.env.local` (git ignores it): `JSA_ACCOUNT_<n>=username,password`.
Sign in with the username. Six accounts are themed on game characters, with a profile and armory each (`src/data/personas.json`). Add, change or remove a line and restart the server; removing one blocks
that sign-in but keeps its progress (a file with no account lines at all changes nothing). Passwords are stored hashed (scrypt), and the session lasts 30 days.

Saves are written to `data/game.db` (SQLite through Node's built-in `node:sqlite`), and the browser
keeps a copy in `localStorage` in case a write fails. The API only answers this computer. The game needs
`npm run dev` or `npm run preview`; a static copy of `dist/` cannot sign anyone in.

```bash
sqlite3 data/game.db "select username, json_extract(data, '$.xp') as xp from users join saves on user_id = id"
```

The browser copy is stored per address, so the dev server always uses port 5180 and fails if it is busy.

## Playing on another Mac

`data/game.db` is committed to this private repo. It holds the accounts (hashed passwords) and your progress, so keep
the repo private.

```bash
npm run save                       # after playing: commits and pushes your progress
git clone <repo> && cd js-now      # first time on the other Mac (needs Node 24)
npm ci && npm run dev              # sign in with the same username and password
```

Before you play, stop the game and pull. Signing in already changes the database file, so drop that change first:

```bash
git restore data/game.db && git pull
```

`restore` discards anything you have not saved from the database, so run `npm run save` when you finish (it signs you
out). Unsaved progress also stays in that browser: sign in again after pulling and it is written back if it is newer. The database is one binary file: progress
made on two Macs without pulling in between cannot be merged. On a Mac without `.env.local` the accounts
in the database are used as they are; to change one there, create the file with every account you want to keep.

To change a password, edit `.env.local`, restart the game (the old password stops working and its sessions end),
then `npm run save`. Change or delete the `.env.local` on your other Mac too: a file with the old password puts it back.

The soundtrack is synthesised in the browser (`src/game/music.js`): a theme for the map, quests, boss fights and interviews,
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
