---
service: web
owner: shop team
tier: critical
reviewed: "2026-12-31"
calls: [checkout]
signals:
  - name: requests
    question: Is anybody calling it?
    query: sum(rate(traces_span_metrics_calls_total{service_name="web",span_kind="SPAN_KIND_SERVER"}[1m]))
    normal: { min: 1 }
    unit: per second
  - name: errors
    question: Do visitors see a failed order?
    query: 100 * (sum(rate(traces_span_metrics_calls_total{service_name="web",span_kind="SPAN_KIND_SERVER",status_code="STATUS_CODE_ERROR"}[1m])) or vector(0)) / sum(rate(traces_span_metrics_calls_total{service_name="web",span_kind="SPAN_KIND_SERVER"}[1m]))
    normal: { max: 1 }
    unit: "%"
  - name: time
    question: How long do the slowest 5% take?
    query: histogram_quantile(0.95, sum by (le) (rate(traces_span_metrics_duration_seconds_bucket{service_name="web",span_kind="SPAN_KIND_SERVER"}[1m])))
    normal: { max: 0.5 }
    unit: s
---

# web

The page a visitor uses. It turns one click on "buy" into one call to checkout.

When it breaks, visitors see "failed" and most of them don't try twice.

## What the numbers don't say

Web does almost nothing itself. When it's slow or failing, the cause is nearly always further down, so go to checkout before you read anything here.
