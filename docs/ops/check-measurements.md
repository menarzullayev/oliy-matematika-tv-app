# Check measurements (2026-12-11, main-oliymat a68833ee)

Measured on a clean clone of `main-oliymat`. Each line is the command and the result.

## L3 share (layers)
`python -I E:/scratch/ci/_tools/l3_share.py <clone> HEAD .ts api/src bot/src packages`
- 19268 / 25555 = 75% of TypeScript lines are inside the layer folders.
- Outside the layers: the non-layered `api/src/ai/` root files (the largest: ai-solve.service.ts, ai-pro.ts, ai-daily.service.ts, ai-quiz.service.ts, ai-guest.ts, ai-feedback.ts, ai-stop.ts, ai-preflight.ts, ai-referral.ts), `api/src/redis/redis.service.ts`, `packages/bot-core/src/index.ts`, `bot/src/index.ts`.
- Reason: the `ai` feature is not layered yet (0008.123). The rest is composition roots and shared infrastructure, which stay flat (0008.123 debt, see AGENTS.md).

## Ignore comments (audit)
`git grep -nE "eslint-disable|@ts-ignore|@ts-expect-error|@ts-nocheck" -- api bot packages webapp ai-worker`
- 25 hits, each with a reason in the same comment:
  - 24 x `react-hooks/exhaustive-deps` in `webapp/src` (reason: effect dependency list kept as written; review per screen);
  - 1 x `react-hooks/rules-of-hooks` in `webapp/src/screens/Home.tsx` (an API call named like a hook, run in a click handler);
  - 1 x `consistent-type-definitions` in `api/src/ai/infrastructure/ui.ts` (an interface has no index signature).

## Repo-wide lint rules switched off
`eslint.config.js`: 39 distinct `@typescript-eslint` and core rules are set to `off` (45 settings across two blocks). Mostly the unsafe-* family, `no-floating-promises`, `no-non-null-assertion`, `no-explicit-any`, `no-unused-vars`, `prefer-nullish-coalescing`, `no-unnecessary-condition`. This is the typing debt (0008.123). Counted by rule, not by file: the rules are repo-wide, so there is no per-file count. Turning any of them on is a separate PR per rule.

## Lint scope (Python)
`python -I E:/scratch/ci/_tools/lint_scope.py <clone> HEAD`
- `oliy-w-user: 0 of 41 .py files not linted`: the 41 Python files in `ai-worker/` are **not linted by any tool in CI**. This is a gap, not a pass. The shared caller runs ESLint only for TypeScript; no Ruff or other Python lint is configured for `ai-worker`.

## Typing diff
`typing_diff.py` compares Python annotations between two refs. This repository's typed code is TypeScript, so the measurement is not applicable. The TypeScript equivalent of the rule is `tsconfig.base.json` `"strict": true` (on).
