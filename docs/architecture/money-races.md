# Money races: what is guarded and what is open

Paid access is two things: rows in `subscriptions` and the flag `users.is_premium`. Approvals, referral rewards and the
hourly expiry job write them only through `api/src/shared/infrastructure/premium-access.ts`, always inside one
transaction. The SQLite driver runs transactions one at a time, so two of these writers cannot interleave.
`api/test/premium-grants.test.mjs` stops one writer after each of its queries and lets another one run.

An admin who sets the flag by hand (`admin.service`) still writes only the flag, outside these functions.

## Closed

| ID | Where | Was | Now |
|----|-------|-----|-----|
| P1 | payment-admin `review`: status read before the flip | never a race: the conditional flip is the guard | the read gives an early answer; the flip decides |
| P2 | payment-admin `review` and referral `claim`: read the expiry, then write a fixed date | two grants to one user could lose paid days or open two rows that run at the same time | read and write are in one transaction, so grants add up |
| P3 | payment-admin `review`: flip, then subscription, then `isPremium` | a failure in between left an approved request without access, and it could not be approved again | one transaction: after a failure the request is still `pending` |
| P6 | `reconcileExpiredPremium`: count the live subscriptions, then clear the flag | a user approved in between lost access; a subscription extended in between was ended | one transaction per user, and the end date is checked again in the write |
| P7 | referral `claim`: referral row, then two rewards | a failure in between lost the reward for good | one transaction: after a failure the claim can be repeated |

## Open

| ID | Where | Race | Effect if it happens |
|----|-------|------|----------------------|
| P4 | payment-admin `review`: flip, then promo release on reject | separate writes | crash between them: promo stays consumed |
| P5 | payment `createRequest`: promo reserved before the request row | reserve, then create | crash between them: one promo use is lost |
| P8 | pricing `quoteFor` and payment `createRequest`: the `maxPerUser` count, then the request row | separate statements | parallel requests can pass the per-user limit; an admin still approves each one |
| P9 | every write outside a transaction | the SQLite driver has one connection, so a plain write joins a transaction that another request has open | if that transaction rolls back, the plain write is lost; shown only with a transaction held open on purpose |

P4 and P5 are marked in code with their number. Fixes come in separate PRs, each with its own test.
