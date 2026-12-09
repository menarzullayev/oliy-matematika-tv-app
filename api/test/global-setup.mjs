// Builds the e2e test database from the repo's migrations and the repo's demo seed (api/prisma/seed.mjs),
// into a temporary file only: prisma/e2e-seed.db (ignored by git). A failure throws, so the run FAILS
// instead of skipping the seed-dependent tests (0008.97). Never touches prisma/malakapro.db (restart-prod.sh).
import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import { existsSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
const apiDir = join(dirname(fileURLToPath(import.meta.url)), "..");
const seedDb = join(apiDir, "prisma", "e2e-seed.db");
const storage = join(apiDir, "prisma", "e2e-storage");
const prismaCli = join(dirname(require.resolve("prisma/package.json")), "build", "index.js");

export default function setup() {
  for (const f of [seedDb, `${seedDb}-journal`]) if (existsSync(f)) rmSync(f);
  rmSync(storage, { recursive: true, force: true });
  const env = { ...process.env, DATABASE_URL: "file:./e2e-seed.db", STORAGE_ROOT: storage };
  const run = (args) =>
    execFileSync(process.execPath, args, { cwd: apiDir, env, stdio: "inherit" });
  run([prismaCli, "migrate", "deploy"]);
  run([join(apiDir, "prisma", "seed.mjs")]);
  if (!existsSync(seedDb)) throw new Error("e2e seed DB was not created");
}
