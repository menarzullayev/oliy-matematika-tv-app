# Feature layers: library pilot (0008.123)

Pattern for each feature: `api/src/<feature>/`, split into four folders.

- `domain/`: pure rules (validation, limits, keys). No Nest, Prisma or I/O imports.
- `application/`: the service and the repository port. The service depends on the port only.
- `infrastructure/`: adapters that implement the port (Prisma). The only place for `PrismaService`.
- `presentation/`: controllers and guards wiring. Calls the service only.
- `<feature>.module.ts`: composition root. Binds the port to its adapter.

Port and token: `export const LIBRARY_REPOSITORY = Symbol("LIBRARY_REPOSITORY")` in `application/library.repository.ts`;
the service injects it with `@Inject(LIBRARY_REPOSITORY)`; the module binds `{ provide: LIBRARY_REPOSITORY, useClass: PrismaLibraryRepository }`.

Transaction form A (default): the port method is one atomic operation. Example:
`suggestIfAllowed({ problem, dedupeKey, userId, since, limit })` runs count, duplicate check and create inside
one `$transaction` in the adapter. The service never sees the transaction.

Transaction form B (multi-step, first needed by ai-pro payments and duels): the port exposes
`transaction<T>(work: (repo: XTxRepository) => Promise<T>): Promise<T>`; `work` receives a repository bound to the
transaction. No shared UnitOfWork.

Layer rule: `eslint-rules/layers.mjs` (one rule, wired in `eslint.config.js`). It checks only the modules in
`STRICT_FEATURES` (now `library` and `shared`). domain imports only domain files and Node builtins;
application imports domain, its own application, shared/domain, common and `@nestjs/common`; infrastructure may
implement the port (`*.repository.ts`) but not services or presentation; presentation never reaches infrastructure.
Barrels (folders, `..`, `index`), other features, `prisma/` (outside infrastructure), and `*.module` files are
forbidden. Dynamic, type-level, `require()` and re-export forms are checked too. To add a feature, add its name to
`STRICT_FEATURES` in the same PR and add its cases to `api/test/library-layers.test.mjs`.

Tests: `api/test/library-limits-e2e.test.mjs` (limits, duplicates, parallel suggests), `api/test/library-e2e.test.mjs`
(validation, moderation, search), `api/test/library-layers.test.mjs` (layer rule, forbidden and allowed forms).

Constants check (each move PR): `node E:/scratch/ci/_tools/consts_diff_ts.mjs <clone> <base> <head> api/src bot/src`.
Every changed line of its output is explained in the PR. New tokens and port results (`ok`, `missing`, `reviewed`,
`LIBRARY_REPOSITORY`) are expected; a changed Redis key, table, route, message, limit or price is not allowed.
