---
service: payment
owner: payments team
tier: critical
reviewed: "2026-12-31"
calls: [bank]
signals:
  - name: requests
    question: Is anybody calling it?
    query: sum(rate(traces_span_metrics_calls_total{service_name="payment",span_kind="SPAN_KIND_SERVER"}[1m]))
    normal: { min: 1 }
    unit: per second
  - name: errors
    question: Are charges refused?
    query: 100 * (sum(rate(traces_span_metrics_calls_total{service_name="payment",span_kind="SPAN_KIND_SERVER",status_code="STATUS_CODE_ERROR"}[1m])) or vector(0)) / sum(rate(traces_span_metrics_calls_total{service_name="payment",span_kind="SPAN_KIND_SERVER"}[1m]))
    normal: { max: 1 }
    unit: "%"
  - name: time
    question: How long do the slowest 5% take?
    query: histogram_quantile(0.95, sum by (le) (rate(traces_span_metrics_duration_seconds_bucket{service_name="payment",span_kind="SPAN_KIND_SERVER"}[1m])))
    normal: { max: 0.4 }
    unit: s
---

# payment

Charges a card at the bank. It keeps no copy of the card.

When it breaks, checkout fails with it.

## What the numbers don't say

Nearly all of its time is spent waiting for the bank. When it's slow, open one trace and compare "ask the bank" with the whole: if they're about equal, the bank is slow, and restarting payment changes nothing.

A charge that checkout gave up on may still go through. Never suggest retrying failed orders before somebody has compared them with the bank's list, because customers could pay twice.
