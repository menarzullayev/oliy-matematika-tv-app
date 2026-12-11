# Test skips (inventory)

Measured 2026-12-11 on `main-oliymat` (a68833ee) with `pnpm exec vitest run`: 906 tests passed, 0 skipped, 0 failed (local Windows run, Node 26, SQLite e2e seed built by `api/test/global-setup.mjs`).

There are 37 skip sites in `api/test`. They fall into four groups.

## 1. Guarded by `prerequisitesMissing()` (33 sites, unreachable)

`api/test/_harness.mjs` `prerequisitesMissing()` throws when the seed database or `dist/main.js` is missing (0008.97), so it never returns a reason. The `t.skip(...)` branches in these files can never run.

- `t.skip(`${missing} — o'tkazib yuborildi`)` (23 sites): access-tokens-only, auth-y12-e2e (3), brand, checkout-e2e, duel-multiselect-e2e, e2e, exam-reports-e2e, integrity-e2e, interaktiv-e2e, library-e2e, library-limits-e2e, live-multiselect-e2e, material-telegram-e2e, materials-e2e, money-characterization-e2e, pricing-e2e, prize-e2e, psycho-e2e (line 29), rasch-e2e (2), solver-e2e.
- `if (prerequisitesMissing()) return t.skip();` (10 sites): l2-1-characterization (3), l2-2-characterization (2), l2-3, l2-4, l2-5, l2-6, l2-8 characterization.

These branches are dead code. Removing them is a cleanup that does not change any result.

## 2. Conditional skips that depend on the environment (4 sites)

| File | Condition | Runs on the owner's machine | On CI |
|---|---|---|---|
| `api/test/ai-onboarding.test.mjs:61` | `ai-worker/aisolver/lint.py` missing | yes (file is in the repo) | runs |
| `api/test/ai-onboarding.test.mjs:71` | `python` (or `AI_PYTHON`) missing or failing | yes | **unknown**: depends on whether the CI runner provides `python`; the shared `ci-node.yml` does not set up Python |
| `api/test/milliy-mock-parser.test.mjs:122` | `C:/Users/nsn/milliy-mock/fanlar/01-matematika/savollar.md` missing | yes | **always skipped**: the source is on the owner's machine, not in the repository |
| `api/test/psycho-e2e.test.mjs:46` | no active psycho simulator in the seed | seed creates one (`api/prisma/seed.mjs`, psycho block) | **unknown**: would skip if the seed's `isActive` flag does not match the query; confirm on a CI run |

## 3. Open items

- The `python` check (group 2) needs a Python setup in CI or a failure instead of a skip. The shared caller `ci-node.yml` does not set it up; the fix belongs in the shared workflow or in an extra job in `.github/workflows/ci.yml`.
- The milliy test always skips on CI. Options: a committed fixture of the same shape, or keep it as a local-only check with its skip reason shown in the run.
- Group 1 cleanup is optional; it does not change results.
