---
alert: CheckoutErrors
service: checkout
reviewed: "2026-12-31"
look_at: [checkout/errors, payment/time, stock/time, payment/errors, stock/errors]
---

# Orders fail in checkout

1. Read the signals above. The alert names checkout because that's where the error is counted, not because the cause is there.
2. If payment or stock takes about a second or more, checkout is giving up on it. Open a failed trace of checkout and see which call ended after one second.
3. If the slow one is payment, compare it with its call to the bank. A slow bank is not ours to fix. Say so, and say since when.
4. If payment or stock has errors of its own, go to that page.

## What to propose

- The bank is slow: tell the payments team, and propose a notice in the shop. Don't propose a longer wait in checkout during the incident: visitors would wait longer for the same failure.
- Never propose to retry the failed orders. Read the payment page for why.
