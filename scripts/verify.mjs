// Usage: node scripts/verify.mjs [file.json ...]   (no args = all data files)
import { readFileSync, readdirSync, existsSync } from 'node:fs';
import { join, resolve, basename } from 'node:path';
import { fileURLToPath } from 'node:url';
import { availableParallelism } from 'node:os';
import { runSnippet, norm, pool } from './lib.mjs';
import { forgeProgram } from '../src/game/runner.ts';

const root = fileURLToPath(new URL('..', import.meta.url));
const dataDir = join(root, 'src/data');
const list = (d) => (existsSync(join(dataDir, d)) ? readdirSync(join(dataDir, d)).filter((f) => f.endsWith('.json')).map((f) => join(dataDir, d, f)) : []);
const args = process.argv.slice(2);
const files = args.length ? args.map((f) => resolve(f)) : [...list('questions'), ...list('codex'), ...list('forge')];

const topics = new Set(JSON.parse(readFileSync(join(dataDir, 'topics.json'), 'utf8')).flatMap((r) => r.topics.map((t) => t.id)));
const errors = [];
const jobs = [];
const ids = new Set();
const prompts = new Map();
let questions = 0, outputs = 0, methods = 0, challenges = 0;

for (const file of files) {
  const name = basename(file);
  const err = (id, m) => errors.push(`${name} ${id}: ${m}`);
  let data;
  try { data = JSON.parse(readFileSync(file, 'utf8')); } catch (e) { err('-', `invalid JSON: ${e.message}`); continue; }

  if (file.includes('/questions/')) {
    for (const q of data) {
      questions++;
      const id = q.id || '(no id)';
      if (!q.id || ids.has(q.id)) err(id, 'missing or duplicate id');
      ids.add(q.id);
      if (!topics.has(q.topic)) err(id, `unknown topic ${q.topic}`);
      if (![1, 2, 3].includes(q.difficulty)) err(id, 'difficulty must be 1|2|3');
      if (!q.question || !q.explanation) err(id, 'question and explanation required');
      if (!Array.isArray(q.options) || q.options.length !== 4) { err(id, 'exactly 4 options'); continue; }
      if (q.options.some((o) => typeof o !== 'string' || !o.trim())) err(id, 'options must be non-empty strings');
      if (new Set(q.options.map((o) => String(o).trim())).size !== 4) err(id, 'options must be distinct');
      if (!Array.isArray(q.why) || q.why.length !== 4 || q.why.some((w) => !w || w.length < 15)) err(id, 'why[] needs 4 real explanations');
      if (!Number.isInteger(q.answer) || q.answer < 0 || q.answer > 3) { err(id, 'answer must be 0..3'); continue; }
      if (q.why?.some((w) => /\boption [A-D1-4]\b|\babove\b|\bbelow\b/i.test(w))) err(id, 'why[] must not refer to option positions (options are shuffled)');
      const key = norm(q.question + (q.code || ''));
      if (prompts.has(key)) err(id, `duplicate of ${prompts.get(key)}`);
      prompts.set(key, id);
      if (q.check === 'output') {
        outputs++;
        if (!q.code) { err(id, 'check:output needs code'); continue; }
        jobs.push(async () => {
          const r = await runSnippet(q.code);
          if (r.error) return err(id, `run failed: ${r.error.slice(0, 200)}`);
          const real = r.lines.join(', ');
          if (norm(q.options[q.answer]) !== norm(real)) err(id, `marked answer ${JSON.stringify(q.options[q.answer])} but real output is ${JSON.stringify(real)}`);
          if (q.options.filter((o) => norm(o) === norm(real)).length > 1) err(id, 'two options look identical to the real output');
        });
      }
    }
  } else if (file.includes('/codex/')) {
    for (const m of data.methods) {
      methods++;
      const id = `${data.id}.${m.name}`;
      for (const k of ['name', 'signature', 'summary', 'returns', 'example', 'gotcha']) if (!m[k]) err(id, `missing ${k}`);
      if (typeof m.mutates !== 'boolean') err(id, 'mutates must be boolean');
      if (!Array.isArray(m.output)) { err(id, 'output[] required'); continue; }
      if (m.skipRun) continue;
      jobs.push(async () => {
        const r = await runSnippet(m.example);
        if (r.error) return err(id, `run failed: ${r.error.slice(0, 200)}`);
        if (norm(r.lines.join('\n')) !== norm(m.output.join('\n'))) err(id, `output says ${JSON.stringify(m.output)} but real is ${JSON.stringify(r.lines)}`);
      });
    }
  } else if (file.includes('/forge/')) {
    for (const c of data) {
      challenges++;
      for (const k of ['id', 'title', 'prompt', 'starter', 'solution', 'tests', 'difficulty']) if (!c[k]) err(c.id, `missing ${k}`);
      jobs.push(async () => {
        const good = await runSnippet(forgeProgram(c.solution, c.tests));
        if (good.lines?.at(-1) !== '__PASS__') err(c.id, `solution does not pass: ${good.error || good.lines.join(' | ')}`);
        const bad = await runSnippet(forgeProgram(c.starter, c.tests));
        if (bad.lines?.at(-1) === '__PASS__') err(c.id, 'starter code already passes the tests');
      });
    }
  }
}

await pool(jobs, availableParallelism(), (job) => job());
console.log(`files ${files.length} | questions ${questions} (${outputs} output-verified) | codex methods ${methods} | forge ${challenges}`);
if (errors.length) { console.error(errors.join('\n')); console.error(`\n${errors.length} problem(s)`); process.exit(1); }
console.log('All checks passed.');
