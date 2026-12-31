---
service: stock
owner: warehouse team
tier: high
reviewed: "2026-12-31"
calls: []
signals:
  - name: requests
    question: Is anybody calling it?
    query: sum(rate(traces_span_metrics_calls_total{service_name="stock",span_kind="SPAN_KIND_SERVER"}[1m]))
    normal: { min: 1 }
    unit: per second
  - name: errors
    question: Are reservations refused?
    query: 100 * (sum(rate(traces_span_metrics_calls_total{service_name="stock",span_kind="SPAN_KIND_SERVER",status_code="STATUS_CODE_ERROR"}[1m])) or vector(0)) / sum(rate(traces_span_metrics_calls_total{service_name="stock",span_kind="SPAN_KIND_SERVER"}[1m]))
    normal: { max: 1 }
    unit: "%"
  - name: time
    question: How long do the slowest 5% take?
    query: histogram_quantile(0.95, sum by (le) (rate(traces_span_metrics_duration_seconds_bucket{service_name="stock",span_kind="SPAN_KIND_SERVER"}[1m])))
    normal: { max: 0.1 }
    unit: s
---

# stock

Reads the items of an order from its database and reserves them.

When it's slow, every page of the shop is slow.

## What the numbers don't say

An order should take one database read for all its items together. Many small reads in one trace mean that a release brought back the "one read for each item" habit. It never fails, so no error will point here.
