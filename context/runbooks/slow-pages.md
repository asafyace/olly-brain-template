---
alert: SlowPages
service: web
reviewed: "2026-12-31"
look_at: [web/time, stock/time, payment/time, checkout/errors]
---

# Pages are slow

1. If CheckoutErrors is firing too, start there. This is the same problem seen from further away.
2. Find the service that is outside its normal time while the ones it calls are fine. That's the one.
3. Open its slowest trace and look at the shape. One long bar is something slow. Many small equal bars are something repeated.

## What to propose

- Many small reads in stock: ask the warehouse team what they released last, and propose going back to the version before it.
- One long wait in payment: follow the runbook for CheckoutErrors, even if that alert is quiet.
