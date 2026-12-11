# Oliy Matematika TV

Telegram bot, NestJS API and Mini App of the Oliy Matematika TV project.

The layout, layer rules and working conventions are in [AGENTS.md](AGENTS.md). Security reports:
[SECURITY.md](SECURITY.md). Deploy notes: [docs/ops/deploy-notes.md](docs/ops/deploy-notes.md).

## Commands

- Install: `pnpm install` (pnpm and Node versions are pinned in `package.json` and `.nvmrc`).
- Checks that CI runs: `pnpm format:check`, `pnpm lint`, `pnpm typecheck`, `pnpm build`, `pnpm test`.
- Environment variables are listed by name in `.env.example`; values never go in the repository.
