# Deploy notes (API ops, Sentry, request id)

Status: the changes below are in open pull requests, not deployed. Nothing in this document deploys anything.

## Pull requests in this change set
| PR | Change | Minimum commit |
|---|---|---|
| #72 | docs: AGENTS.md, CLAUDE.md, SECURITY.md | set after merge |
| #73 | ops server on 127.0.0.1 (OPS_PORT), Healthchecks heartbeat (HC_PING_KEY), `.sops.yaml` | set after merge |
| #74 | Sentry init (SENTRY_DSN), privacy test | set after merge |
| #75 | request id header; error lines carry request_id and user_id | set after merge |
| #76 | docs: test skip inventory | docs only |
| #77 | docs: check measurements | docs only |
| #78 | CI: required files, fluent, diff coverage 80, line coverage floor 73 | CI only |

The minimum commit for the API is the head of the last merged code PR among #73, #74 and #75, after merge into `main-oliymat`.

## New environment variables (names only; values live in the sops-encrypted env file)
- `OPS_PORT`: optional. When set, the API starts `/health`, `/ready` and `/metrics` on `127.0.0.1:OPS_PORT`. Choose a free port that no reverse proxy or tunnel forwards. Unset = no ops server.
- `HC_PING_KEY`: optional. Healthchecks.io key for the API heartbeat, slug `oliy-api`. Unset = nothing is sent. The key is never written to a log.
- `SENTRY_DSN`: optional. Unset = Sentry off. Set = uncaught exceptions, unhandled rejections and explicit captures are sent, with data collection off.
- `SENTRY_SAMPLE_RATE`: optional, default 1.

## Ports
- API public port: `PORT` (unchanged, default 8010, listens on 0.0.0.0).
- Ops port: `OPS_PORT` (new, optional, 127.0.0.1 only).

## Healthchecks check
- Slug `oliy-api`. The heartbeat sends `/start` at startup, then a plain ping every 60 s while `/ready` would answer 200, and `/fail` otherwise.
- Readiness: the process has finished listening and `SELECT 1` answers within 2 s.
- Create the check in Healthchecks with the slug `oliy-api` before setting `HC_PING_KEY`; `?create=1` also creates it on the first ping.

## Not deployed by this change set
- The bot process (`bot/`) has no ops server and no heartbeat yet (see the PR #75 description).
- Handled HTTP 500 responses are not sent to Sentry (only uncaught exceptions, unhandled rejections and explicit captures).
- The money-work item #31 is not part of this repository's change set; I did not verify what it covers here. The owner decides whether it applies.
- No production deploy, no release, no database migration in these PRs.
