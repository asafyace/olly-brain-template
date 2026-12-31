---
name: debug-incident
description: Investigate a production symptom step by step, show the evidence, and separate what is proven from what is guessed.
---

When this skill is invoked, work through these steps in order.

## 1. Frame the problem
State in two lines: the symptom, who is affected, and when it started.
If the service, environment or start time is missing, ask for it before querying.

## 2. Check what changed
Look for deploys, configuration changes and alerts around the start time.

## 3. Compare with normal
Compare the bad window with an earlier window of the same length, for errors,
latency and traffic. Say which of them moved first.

## 4. Follow one failing request
Take a real failing trace. Name the first span that fails or slows down, then
read the logs of that service for the same request.

## 5. Look for silence
Check for data that stopped arriving. A broken component can report zero errors.

## 6. Report
- **Cause:** one sentence, or "not found yet".
- **Proven:** each claim with the query and time range behind it.
- **Guessed:** what still needs a check, and how to check it.
- **Not looked at:** data sources or time ranges you skipped.
- **Next action:** one step, and whether it can be undone.
