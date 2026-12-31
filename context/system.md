# The shop

A small web shop that sells one thing: orders. Four services, one database, one bank.

```mermaid
flowchart LR
  user((visitor)) --> web --> checkout
  checkout --> stock
  checkout --> payment --> bank[(bank)]
```

## What matters, in order

1. Visitors can buy. Everything else can wait.
2. Nobody pays twice.
3. Pages feel quick: under half a second.

## How to look

Every request leaves a trace, and every number on the service pages is counted from those traces. There are no logs in this system, so don't spend time looking for them.

## Words we use

- **Order**: one click on "buy". It passes through all four services.
- **Bank**: somebody else's system. We can see how long it takes and nothing more, and we can't fix it.
