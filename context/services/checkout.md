---
service: checkout
owner: shop team
tier: critical
reviewed: "2026-12-31"
calls: [stock, payment]
signals:
  - name: requests
    question: Is anybody calling it?
    query: sum(rate(traces_span_metrics_calls_total{service_name="checkout",span_kind="SPAN_KIND_SERVER"}[1m]))
    normal: { min: 1 }
    unit: per second
  - name: errors
    question: Do orders fail?
    query: 100 * (sum(rate(traces_span_metrics_calls_total{service_name="checkout",span_kind="SPAN_KIND_SERVER",status_code="STATUS_CODE_ERROR"}[1m])) or vector(0)) / sum(rate(traces_span_metrics_calls_total{service_name="checkout",span_kind="SPAN_KIND_SERVER"}[1m]))
    normal: { max: 1 }
    unit: "%"
  - name: time
    question: How long do the slowest 5% take?
    query: histogram_quantile(0.95, sum by (le) (rate(traces_span_metrics_duration_seconds_bucket{service_name="checkout",span_kind="SPAN_KIND_SERVER"}[1m])))
    normal: { max: 0.5 }
    unit: s
---

# checkout

Takes an order: it reserves the items in stock, then charges the card through payment.

When it breaks, no orders come in at all.

## What the numbers don't say

Checkout waits one second for each call and then gives up. It reports that as **its own** error. The slow service answers a moment later and reports nothing wrong. So errors in checkout with no errors in stock or payment don't clear those two: look at their time, not at their errors.

It reserves the items before it charges the card, and nothing gives them back when the charge fails. A long failure leaves items reserved that nobody bought.
