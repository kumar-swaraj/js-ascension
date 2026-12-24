// Writes .env.local with one account per character and a random password for each.
// It never overwrites an existing file.
import { randomBytes } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';

const file = new URL('../.env.local', import.meta.url);
const personas = JSON.parse(readFileSync(new URL('../src/data/personas.json', import.meta.url), 'utf8'));
const lines = personas.map((p, i) => `JSA_ACCOUNT_${i + 1}=${p.username},${randomBytes(12).toString('base64url')}`);

try {
  writeFileSync(file, `# username,password. Only you can add accounts; restart the server after a change.\n${lines.join('\n')}\n`, { flag: 'wx', mode: 0o600 });
  console.log(`Created .env.local with ${lines.length} accounts. Open it to see the passwords.`);
} catch (e) {
  if (e.code !== 'EEXIST') throw e;
  console.log('.env.local already exists; nothing changed.');
}
