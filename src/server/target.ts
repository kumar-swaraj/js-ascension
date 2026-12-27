import { createHash } from 'node:crypto';

// Both URLs come from one place. A database named in the shell, even as "" (meaning local), hides
// both lines of .env.local, so a test database can never be swapped for the one in the file.
type Env = Record<string, string | undefined>;

export function pickTarget(shell: Env, file: Env): string {
  const source = shell.DATABASE_URL === undefined && shell.DATABASE_URL_UNPOOLED === undefined ? file : shell;
  return source.DATABASE_URL_UNPOOLED || source.DATABASE_URL || '';
}

// A Neon endpoint is named by the first label of its host; the pooled address adds "-pooler".
export const endpointId = (url: string) => new URL(url).hostname.split('.')[0]!.replace(/-pooler$/i, '').toLowerCase();

// Why a preview build must not migrate, or '' when it may. The reasons never quote a URL: it holds a password.
export function previewRefusal(env: Env, productionHash: string): string {
  const { DATABASE_URL: pooled, DATABASE_URL_UNPOOLED: direct } = env;
  if (!pooled || !direct || !URL.canParse(pooled) || !URL.canParse(direct)) return 'it needs a valid DATABASE_URL and DATABASE_URL_UNPOOLED';
  // A `host` parameter would send the connection somewhere other than the address says.
  if ([pooled, direct].some((url) => new URL(url).searchParams.has('host'))) return 'a database URL may not carry a host parameter';
  if (endpointId(pooled) !== endpointId(direct)) return 'DATABASE_URL and DATABASE_URL_UNPOOLED name different databases';
  if (createHash('sha256').update(endpointId(direct)).digest('hex') === productionHash) return 'its database is the production one';
  return '';
}
