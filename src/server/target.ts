// Both URLs come from one place. A database named in the shell, even as "" (meaning local), hides
// both lines of .env.local, so a test database can never be swapped for the one in the file.
type Env = Record<string, string | undefined>;

export function pickTarget(shell: Env, file: Env): string {
  const source = shell.DATABASE_URL === undefined && shell.DATABASE_URL_UNPOOLED === undefined ? file : shell;
  return source.DATABASE_URL_UNPOOLED || source.DATABASE_URL || '';
}
