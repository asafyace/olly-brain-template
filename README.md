# olly-brain-template

[![tests](https://github.com/asafyace/olly-brain-template/actions/workflows/check.yml/badge.svg)](https://github.com/asafyace/olly-brain-template/actions/workflows/check.yml) [![license: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE) ![node 22.18+](https://img.shields.io/badge/node-22.18%2B-339933)

A template for writing down what an AI agent should know about your system before it gets paged, with a check that compares those pages with the running system.

A runbook that went stale is worse for an agent than for a person. A person works around it, an agent believes it.

```mermaid
flowchart LR
  people([Your team]) -- writes --> pages["Context pages<br/>services, runbooks, incidents"]
  pages -- read before anything else --> agent([Any AI agent])
  system[(Your running system)] -- telemetry, read only --> agent
  pages <-- "npm run check:live<br/>do they still agree?" --> system
```

## ✨ Technologies

- `TypeScript`
- `Node.js`
- `Docker Compose`
- `OpenTelemetry`
- `Prometheus`
- `Jaeger`
- `GitHub Actions`

## 🚀 Features

- Context pages for services, runbooks and incidents, written for any AI agent
- A check that fails when the pages and the running system stop agreeing
- A small demo shop with three faults you can switch on
- A debugging skill and rules for Olly, not yet tested on a live tenant

## 📍 The Process

I set the goal and Claude, an AI, wrote the code, the tests and most of this text. The idea was to test context pages like code, so a demo shop came with it: healthy, broken in two ways, and changed by a new service that nobody wrote down. It was first published as `oncall-context` and then renamed.

## 🚦 Running the Project

You need Docker and Node 22.18 or newer. No account and no key.

```bash
git clone https://github.com/asafyace/olly-brain-template && cd olly-brain-template
npm ci
FAULT=slow-bank npm run demo
```

Give it a minute, then look at it the way an agent would:

```bash
npm run --silent look -- alerts
npm run --silent look -- signals
```

```
service   signal    now             normal
checkout  errors    100 %           up to 1 %              OUTSIDE NORMAL
checkout  time      1.5 s           up to 0.5 s            OUTSIDE NORMAL
payment   errors    0 %             up to 1 %
payment   time      3.9 s           up to 0.4 s            OUTSIDE NORMAL
stock     errors    0 %             up to 1 %
stock     time      0.024 s         up to 0.1 s
```

The alert says checkout. Checkout has all the errors, and payment has none. The trace tells another story:

```
$ npm run --silent look -- trace checkout
checkout: POST /order 1.03 s  FAILED: gave up on payment after 1 second
  checkout: call stock 23 ms
  checkout: call payment 1.00 s  FAILED: gave up on payment after 1 second
    payment: POST /charge 3.60 s
      payment: ask the bank 3.60 s
```

The bank was slow, checkout stopped waiting, and the one that gave up counted the error. [The checkout page](context/services/checkout.md) says so in advance, and [the payment page](context/services/payment.md) says why nobody should retry those orders.

| Start it with | What breaks | What makes it hard |
| --- | --- | --- |
| `FAULT=slow-bank` | Every order fails | The errors are counted in the wrong service |
| `FAULT=many-reads` | Every page is slow | Nothing fails, so no error points anywhere |
| `FAULT=new-service` | Nothing, yet | The shop changed and its pages didn't |

`npm run demo` with no fault puts it right again, and `npm run demo:stop` ends it.

**With an agent:** open the folder in any coding agent that can run commands and ask "What is wrong with the shop?" Many read [AGENTS.md](AGENTS.md) by themselves. If yours doesn't, tell it to. The commands above are all it needs.

## Why the check matters more than the pages

A runbook that went stale is worse for an agent than for a person. A person shrugs and works around it. An agent believes it.

So these pages are tested like code. Every service page lists the queries that show its health and what is normal. The check runs them and compares the pages with what the telemetry shows: which services are alive, who calls whom, which alerts exist. When a release adds a service that nobody wrote down, this is what the build says:

```
error    context/services: "coupons" is running and has no page: npm run draft -- coupons
error    context/services/checkout.md: checkout -> coupons happens and is not written down
```

## Use it with Olly

The [olly](olly) folder has a debugging skill and a few rules for Olly, the Coralogix observability agent. It has not been tested on a live tenant yet.

## Use it for your own system

It works with anything that speaks the Prometheus API, for queries and for alert rules. Traces come from Jaeger, and you can leave them out.

1. **Point it at your telemetry.** Set the address in [context/config.yaml](context/config.yaml), and the two queries that list your services and who calls whom. A token goes in `CONTEXT_TOKEN`, never in a file.
2. **Clear out the shop.** Delete the pages in `services`, `runbooks` and `incidents`, and rewrite [system.md](context/system.md). Half a page is enough.
3. **Draft the pages.** `npm run draft -- <service>` starts one with its calls and its signals as measured. What only people know stays a TODO, and the check refuses a page that nobody owns.
4. **Write the part that numbers don't say.** Two or three things you'd tell a colleague on their first night on call. This is where the value is, and no tool can write it for you.
5. **Put the check in your build.** `npm run check` on every change. `npm run check:live` once a day, from somewhere that can reach your telemetry.

Start with the service that wakes people up most often, not with all of them.

## What the check catches

**In the files:** a missing owner, a misspelt name, a link or signal that is gone, two runbooks for one alert, advice nobody reread in six months, a context too big to be worth reading, and passwords, keys and email addresses, because all of this is sent to a model.

**Against the running system:** a query that finds nothing, a service or a call that nobody wrote down, a page about a service that is gone, an alert without a runbook and a runbook without an alert.

A value outside its normal range is only a warning. That's an incident, or a new normal, and the page isn't wrong.

## What it doesn't do

- **I haven't measured whether agents answer better with it.** I'd expect it for faults like the slow bank, and expecting isn't measuring.
- **The check can't judge advice.** It knows that a runbook points at real signals, not that its steps are wise. That's what the review date is for.
- **It doesn't run an agent or fix anything.** Nothing here changes your system. What an agent may do in your system is decided by the access you give it, not by a sentence in AGENTS.md.
- **The shop is a toy.** Its bank and its database are timers. The traces, the metrics and the alerts are real.

## How it's tested

`npm test` covers the check itself. The build also starts the real shop four times: healthy, with each fault, and through the whole story of a new service, from the failing check to a written page. The outputs on this page come from those runs, shortened.

[MIT license](LICENSE)
