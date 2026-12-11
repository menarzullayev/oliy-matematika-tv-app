# Deploy notes (API and bot ops, Sentry, request id, licence)

Status: the changes below are in open pull requests, not deployed. Nothing in this document deploys anything.

## Pull requests in this change set
| PR | Change | Minimum commit |
|---|---|---|
| #72 | docs: AGENTS.md, CLAUDE.md, SECURITY.md (default branch named) | set after merge |
| #73 | API ops server on 127.0.0.1 (OPS_PORT; a busy port is logged and the API runs on), Healthchecks heartbeat (HC_PING_KEY), `.sops.yaml` | set after merge |
| #74 | API Sentry init (SENTRY_DSN); 5xx errors reported through the global filter; 4xx never | set after merge |
| #75 | request id header; error lines carry request_id and user_id | set after merge |
| #76 | docs: test skip inventory | docs only |
| #77 | docs: check measurements | docs only |
| #78 | CI caller: required files, fluent, diff coverage 80, line coverage floor 73; LICENSE | CI only |
| #80 | bot process: ops server (BOT_OPS_PORT; a busy port is logged and the bot runs on), getMe readiness, heartbeat (BOT_HC_PING_KEY, slug oliy-bot), bot.catch logs ids and update kind | set after merge |
| #82 | test harness: skip ports that fetch refuses (10080 among them) | test only |
| #83 | ai-worker: ruff configuration, lint fixes, formatting, CI job `ai-worker-lint` | CI and Python lint only |

The minimum commit for the API is the head of the last merged code PR among #73, #74 and #75, after merge into `main-oliymat`. The bot minimum commit is #80's head after merge.

## New environment variables (names only; values live in the sops-encrypted env file)
- `OPS_PORT`: optional. When set, the API starts `/health`, `/ready` and `/metrics` on `127.0.0.1:OPS_PORT`. A busy port is logged (`ops_port_unavailable`) and the API keeps running without probes.
- `HC_PING_KEY`: optional. Healthchecks.io key for the API heartbeat, slug `oliy-api`. Unset = nothing is sent.
- `BOT_OPS_PORT`: optional. The bot's ops server on `127.0.0.1:BOT_OPS_PORT`; must differ from `OPS_PORT`. A busy port is logged (`ops_port_unavailable`) and the bot keeps running.
- `BOT_HC_PING_KEY`: optional. Healthchecks.io key for the bot heartbeat, slug `oliy-bot`. Its own variable, not `HC_PING_KEY`. Unset = nothing is sent.
- `SENTRY_DSN`: optional. Unset = Sentry off. Set = uncaught exceptions, unhandled rejections, explicit captures and server errors (5xx) are sent, with data collection off. Client errors (4xx) are never sent.
- Bot: the bot process reads the same `SENTRY_DSN` from the same env file. It sends uncaught exceptions, unhandled rejections and handler failures (one event per failing update: error type and frames, update id, user id, chat id and update kind as tags; no message text, no token). Unset = off. To send bot events to a separate project, the owner would need a separate variable; this change uses one.
- `SENTRY_SAMPLE_RATE`: optional, default 1.

Logging: a valid incoming `X-Request-Id` is kept, anything else gets a new id; it is returned in the response header and logged with error lines. Bot error lines carry update id, user id, chat id and the update kind, never message text.

## Ports
- API public port: `PORT` (unchanged, default 8010, listens on 0.0.0.0).
- API ops port: `OPS_PORT` (new, optional, 127.0.0.1 only).
- Bot ops port: `BOT_OPS_PORT` (new, optional, 127.0.0.1 only).

## Healthchecks checks
- API: slug `oliy-api`. `/start` at startup; a plain ping every 60 s while `/ready` would answer 200, `/fail` otherwise. Readiness: the process has finished listening and `SELECT 1` answers within 2 s.
- Bot: slug `oliy-bot`. Same cadence. Readiness: Telegram answered `getMe` within the last 5 min.
- Create each check in Healthchecks with its slug before setting its key; `?create=1` also creates it on the first ping.

## Not deployed by this change set
- No production deploy, no release, no database migration in these PRs.
- The LICENSE text is the owner's standard text; it applies to the repository once #78 merges.
