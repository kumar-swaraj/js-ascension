// Run by Vercel before `next build`. A preview build updates the tables of its own database. A production
// build only reads, and fails if the database is behind: migrate by hand first
// (`npm run db:migrate -- --hosted`). Reads the environment only.
import { migrateRemote, missingRemote } from '../src/server/db.ts';
import { previewRefusal } from '../src/server/target.ts';

// SHA-256 of the production database's endpoint id, so a preview that was given it by mistake is refused.
// A hash, because this repository is public.
const PRODUCTION = '115383d0e034c307569b7a5fd66396a070400ab626e3d3f1634cd12459f3412f';

// Only the message of the database's own error, never the whole object or a URL.
function fail(what: string, e?: unknown): never {
  const error = e as (Error & { cause?: Error }) | undefined;
  console.error(error ? `${what}: ${(error.cause ?? error).message}` : what);
  process.exit(1);
}

const { VERCEL_ENV, DATABASE_URL, DATABASE_URL_UNPOOLED } = process.env;

if (VERCEL_ENV === 'preview') {
  const refusal = previewRefusal(process.env, PRODUCTION);
  if (refusal) fail(`Preview migration refused: ${refusal}`);
  await migrateRemote(DATABASE_URL_UNPOOLED!).catch((e: unknown) => fail('Preview migration failed', e));
  console.log('The preview database is up to date.');
} else if (VERCEL_ENV === 'production') {
  const url = DATABASE_URL_UNPOOLED || DATABASE_URL;
  // Checked here because the error from a bad URL quotes all of it, password included.
  if (!url || !URL.canParse(url)) fail('A production build needs a valid database URL to check its migrations');
  const missing = await missingRemote(url).catch((e: unknown) => fail('Could not check the production database', e));
  if (missing.length) fail(`The production database is behind (${missing.join(', ')}). Run \`npm run db:migrate -- --hosted\`, then deploy again.`);
  console.log('The production database has every migration. Nothing was written.');
} else {
  console.log('Not a Vercel deploy: the database is left alone.');
}
