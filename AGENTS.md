# Working rules (AGENTS.md)

Read this file before changing the repository. `CLAUDE.md` imports it.

## Layout
- `api/` NestJS API (`api/src/<feature>/{presentation,application,domain,infrastructure}`, Nest `*.module.ts` at the feature root).
- `bot/` Telegram bot; `webapp/` Mini App (React, Vite); `packages/` shared TypeScript packages; `ai-worker/` Python worker.
- `api/src/common`, `api/src/storage`, `api/src/redis`, `api/src/prisma` are flat, not layered (see the debt note below).

## Commands
- Install: `pnpm install` (pnpm and Node versions are pinned in `package.json` and `.nvmrc`).
- Checks that CI runs (see `.github/workflows/ci.yml` and the shared `ci-node.yml`): `pnpm format:check`, `pnpm lint`,
  `pnpm typecheck`, `pnpm build`, `pnpm test`.

## Layers (enforced by lint: `local/layers`, `eslint-rules/layers.mjs`)
- Only the features listed in `STRICT_FEATURES` are checked. A feature joins that list in its own PR, with negative tests in `api/test/library-layers.test.mjs`.
- domain imports domain files of its own module or `shared`, and Node builtins only.
- application imports domain, its own application files, `shared/domain`, `common` and `@nestjs/common`.
- infrastructure imports domain, its own repository or port files, `shared/domain`, `common`, and Prisma.
- presentation imports domain, application, its own presentation files, `shared/domain`, `common`, and the auth guards.
- Telegram packages (`grammy`, `@malakapro/bot-core`) only in presentation and infrastructure.
- A feature reaches another feature only through its module file.

## Debt (0008.123)
- `api/src/common`, `api/src/storage`, `api/src/redis` and `api/src/prisma` stay flat for now. The layer rule already limits who may import them. Folder layering is a later decision; no folder moves until then.
- Root files of `api/src/ai/` are not layered yet. The webhook reaches them only through `api/src/ai/ai.module.ts` (re-exports, marked as a shortcut). Remove those re-exports when `ai` is layered.

## Data and secrets
- Never commit `.env`, real tokens, sessions or personal data. `.env.example` lists names only.
- Database changes: edit the Prisma schema, generate, and add a migration.

## Delivery
- Work on a branch; `main-oliymat` changes only through a pull request with green CI.
- Commits and PR titles use Conventional Commits. Do not add AI attribution (no co-author or generated-by lines).
- Verify before pushing: the checks above, with the test count compared to the base branch.
