# Content authoring rules

Project: "JS Ascension", a local React quiz game for JavaScript interview prep. Write for an experienced developer preparing for interviews.
Topic ids and regions: `src/data/topics.json`.

## Question files: `src/data/questions/<topicId>.json` (one file per topic, a JSON array)
```json
{
  "id": "closures-001",
  "topic": "closures",
  "difficulty": 2,
  "question": "What does this log?",
  "code": "for (var i = 0; i < 3; i++) setTimeout(() => console.log(i));",
  "check": "output",
  "options": ["3, 3, 3", "0, 1, 2", "2, 2, 2", "undefined, undefined, undefined"],
  "answer": 0,
  "why": ["Correct: ...", "Wrong: ...", "Wrong: ...", "Wrong: ..."],
  "explanation": "The underlying concept in 2-4 sentences, ending with what to say in an interview."
}
```
- `difficulty`: 1 junior, 2 mid, 3 senior. Per topic roughly 30% / 45% / 25%.
- Exactly 4 distinct, plausible options. `why[i]` explains option i specifically: the misconception that leads someone to pick it and why it is false. Never refer to option letters/positions, "above" or "below" (options are shuffled).
- The learner sees the `why` of a wrong pick and then retries, so a wrong option's `why` must NOT reveal or name the correct answer. Teach the mistake, do not give it away. `explanation` is shown only after solving.
- `code` is optional. Use `\n` for newlines. Keep it short enough to read on screen (<= 15 lines).
- `check: "output"` whenever the question asks what code logs. The verifier runs `code` in a sandbox and requires the correct option to equal the console lines joined with ", " (whitespace and quotes ignored). Arrays print like `[ 1, 2 ]`, objects like `{ a: 1 }`, Map like `Map(1) { 'a' => 1 }`. An uncaught error adds one line with just its name (e.g. `TypeError`), so for code that logs 1 then throws, the option is `1, TypeError`. In catch blocks log `e.name`, not the error object.
- The sandbox is a sloppy-mode script (top-level `this` is the global, like a browser). No DOM, no fetch, no import/export: do not set `check` on those.
- Prefer output questions where they fit (at least 40% in language topics). The rest are concept / scenario / "which implementation is correct" questions, as really asked in interviews.
- No duplicates, no trivia nobody asks, no ambiguous or environment-dependent answers. Facts must be current (ES2025 is published; do not call Stage <4 proposals standard).

## Codex files: `src/data/codex/<id>.json`
```json
{ "id": "array", "name": "Array", "methods": [
  { "name": "splice", "signature": "arr.splice(start, deleteCount?, ...items)", "summary": "one line", "returns": "array of removed elements",
    "mutates": true, "example": "const a=[1,2,3];\nconsole.log(a.splice(1,1));\nconsole.log(a);", "output": ["[ 2 ]", "[ 1, 3 ]"],
    "gotcha": "the trap interviewers probe", "category": "Add / remove" } ] }
```
`output` is one string per console line, exactly as the sandbox prints. `skipRun: true` only for things Node 24 cannot run.

## Forge files: `src/data/forge/<id>.json` (array of coding challenges)
```json
{ "id": "debounce", "title": "Debounce", "difficulty": 2, "topic": "functions", "prompt": "plain text task with example",
  "starter": "function debounce(fn, ms) {\n  // your code\n}", "solution": "function debounce(fn, ms) { ... }",
  "hints": ["...", "..."], "explanation": "approach and what interviewers look for",
  "tests": "let n = 0; const d = debounce(() => n++, 10); d(); d(); await new Promise(r => setTimeout(r, 30)); assert(n === 1, 'should run once');" }
```
`tests` is the body of an async function with `assert(cond, message)` available. The solution must pass, the starter must fail. No DOM or Node APIs; tests must finish within 2 seconds.

## Before you commit
Run `node scripts/verify.mjs <your files>` and fix every problem. The verifier executes the code in question files
(with Node's permission model and an empty environment, which limits it but is not a security sandbox), so do not run it on files you do not trust. Read the real output it reports and fix the question, its options AND its explanations (never only flip `answer`). 