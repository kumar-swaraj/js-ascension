// Runs one snippet (read from stdin) as a browser-like sloppy script and prints its console lines as JSON.
import vm from 'node:vm';
import { inspect } from 'node:util';

const chunks = [];
for await (const c of process.stdin) chunks.push(c);
const code = Buffer.concat(chunks).toString('utf8');

const lines = [];
const fmt = (v) => {
  if (typeof v === 'string') return v;
  if (v && typeof v === 'object' && typeof v.stack === 'string' && typeof v.message === 'string') return `${v.name}: ${v.message}`;
  return inspect(v, { breakLength: Infinity, depth: 6, compact: true });
};
const log = (...a) => lines.push(a.map(fmt).join(' '));
const fail = (e) => lines.push((e && e.name) || `Uncaught ${fmt(e)}`);

process.on('uncaughtException', fail);
process.on('unhandledRejection', fail);
process.on('exit', () => process.stdout.write(JSON.stringify(lines)));

// The process is thrown away after one snippet, so run in this realm: built-ins such as
// structuredClone and instanceof then behave exactly as they do in a browser.
globalThis.window = globalThis.self = globalThis;
globalThis.console = { log, info: log, warn: log, error: log };
try {
  new vm.Script(code).runInThisContext({ timeout: 2000 });
} catch (e) {
  fail(e);
}
