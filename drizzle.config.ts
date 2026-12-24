// Only used to generate migration files (`npm run db:generate`); applying them is scripts/db-migrate.ts.
import { defineConfig } from 'drizzle-kit';

export default defineConfig({ dialect: 'postgresql', schema: './src/server/schema.ts', out: './drizzle' });
