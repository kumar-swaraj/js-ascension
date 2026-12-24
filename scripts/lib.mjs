import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const runner = fileURLToPath(new URL('./run-snippet.mjs', import.meta.url));

export function runSnippet(code, timeoutMs = 5000) {
  return new Promise((resolve) => {
    // Snippets get an empty environment and may read nothing but the runner: no files, child processes or workers.
    const p = spawn(process.execPath, ['--permission', `--allow-fs-read=${runner}`, runner], { stdio: ['pipe', 'pipe', 'pipe'], env: {} });
    let out = '';
    let err = '';
    const t = setTimeout(() => p.kill('SIGKILL'), timeoutMs);
    p.stdout.on('data', (d) => (out += d));
    p.stderr.on('data', (d) => (err += d));
    p.on('close', () => {
      clearTimeout(t);
      try { resolve({ lines: JSON.parse(out) }); } catch { resolve({ error: err || 'timed out / no output' }); }
    });
    p.stdin.end(code);
  });
}

export const norm = (s) => String(s).replace(/["'`\s]/g, '');

export async function pool(items, size, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: size }, async () => {
    while (i < items.length) await fn(items[i++]);
  }));
}
