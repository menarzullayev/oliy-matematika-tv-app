# Money races: known, not fixed in the Y1-1 move

The Y1-1 move keeps the order of every money write. Each race below is marked in code with its P-number.
Fixes come in separate PRs, one race per PR, each with its own test.

| ID | Where | Race | Effect if it happens |
|----|-------|------|----------------------|
| P1 | payment-admin `review`: status read before the flip | the read is not the guard; the `updateMany` flip is | none today (the flip guards it) |
| P2 | payment-admin `review`: find active subscription, then create or update | two approvals of one user's requests can both create a subscription | two active subscription rows for one user |
| P3 | payment-admin `review`: subscription write, then `isPremium` | separate statements | crash between them: `isPremium` stays stale |
| P4 | payment-admin `review`: flip, then promo release on reject | separate writes | crash between them: promo stays consumed |
| P5 | payment `createRequest`: promo reserved before the request row | reserve, then create | crash between them: one promo use is lost |

Mapping to the earlier plan table: P1 to P5 are the rows of the Y1-1 race list; nothing else in the move is
a write race that the characterization tests do not already pin.
