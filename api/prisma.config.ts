import { config } from "dotenv";
import { resolve } from "node:path";
import { defineConfig } from "prisma/config";
import { sqliteUrl } from "./prisma/client-options.cjs";

// Prisma 7 no longer reads .env files by itself. Already exported variables win, then api/.env,
// then the monorepo root .env that main.ts loads.
config({ path: [resolve(__dirname, ".env"), resolve(__dirname, "../.env")], quiet: true });

const url = process.env.DATABASE_URL;

export default defineConfig({
  schema: "prisma/schema.prisma",
  migrations: { path: "prisma/migrations" },
  // `prisma generate` runs without a database URL. A PostgreSQL URL is passed through for
  // `prisma validate --schema prisma/schema.postgres.prisma` (scripts/make-postgres-schema.mjs).
  datasource: url ? { url: url.startsWith("file:") ? sqliteUrl(url) : url } : undefined,
});
