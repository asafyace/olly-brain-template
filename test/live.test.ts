import assert from "node:assert/strict";
import { test } from "node:test";
import type { AlertRule, Sample } from "../src/backend.ts";
import { loadContext } from "../src/context.ts";
import { draftService } from "../src/draft.ts";
import { checkLive, type Reader } from "../src/live.ts";
import { lookAtAlerts, lookAtSignals } from "../src/look.ts";
import { service, write } from "./helpers.ts";

const one = (value: number): Sample[] => [{ labels: {}, value }];
const rule = (name: string, state = "inactive"): AlertRule => ({ name, state, labels: {}, annotations: { summary: "Something is wrong" } });

/** A system that does exactly what the test context says, with changes on top. */
function system(changes: Record<string, Sample[] | Error> = {}, alerts = [rule("Errors")]): Reader {
  const answers: Record<string, Sample[] | Error> = {
    services: ["web", "pay"].map((name) => ({ labels: { name }, value: 1 })),
    calls: [["user", "web"], ["web", "pay"], ["pay", "bank"]].map(([a, b]) => ({ labels: { a: a!, b: b! }, value: 1 })),
    "errors(web)": one(0),
    "errors(pay)": one(0),
    ...changes,
  };
  return {
    async query(query) {
      const answer = answers[query];
      if (!answer) throw new Error(`no answer for ${query}`);
      if (answer instanceof Error) throw answer;
      return answer;
    },
    alerts: async () => alerts,
  };
}
const check = async (reader: Reader, files = {}) => (await checkLive(loadContext(write(files)), reader)).map((f) => `${f.level} ${f.file}: ${f.message}`);
const finds = async (reader: Reader, patterns: RegExp[], files = {}) => {
  const found = await check(reader, files);
  assert.equal(found.length, patterns.length, found.join("\n"));
  for (const pattern of patterns) assert.ok(found.some((f) => pattern.test(f)), `${pattern} in:\n${found.join("\n")}`);
};

test("a system that matches its context has nothing to report", async () => assert.deepEqual(await check(system()), []));

test("a value outside normal is a warning, because the page isn't wrong", () =>
  finds(system({ "errors(pay)": one(40) }), [/^warning .*pay\.md: signal "errors" is 40, and normal is up to 1/]));

test("a query that finds nothing is an error, because the agent would be blind", () =>
  finds(system({ "errors(pay)": [] }), [/^error .*finds nothing/]));

test("a query that gives many numbers, no number or a complaint is an error", async () => {
  await finds(system({ "errors(pay)": [...one(1), ...one(2)] }), [/2 numbers instead of one/]);
  await finds(system({ "errors(pay)": one(NaN) }), [/no traffic/]);
  await finds(system({ "errors(pay)": new Error("parse error") }), [/its query fails: parse error/]);
});

test("a service nobody wrote down is an error, and so is the call to it", () =>
  finds(
    system({
      services: ["web", "pay", "gift"].map((name) => ({ labels: { name }, value: 1 })),
      calls: [["web", "pay"], ["pay", "bank"], ["web", "gift"]].map(([a, b]) => ({ labels: { a: a!, b: b! }, value: 1 })),
    }),
    [/"gift" is running and has no page/, /web\.md: web -> gift happens and is not written down/],
  ));

test("a page about a service that is gone is an error", () =>
  finds(system({ services: [{ labels: { name: "web" }, value: 1 }] }), [/pay\.md: "pay" has a page and shows no sign of life/]));

test("a quiet service may be silent", () =>
  finds(system({ services: [{ labels: { name: "web" }, value: 1 }], "errors(pay)": [] }), [], {
    "services/pay.md": service("pay", { calls: "[bank]", extra: "quiet: true" }),
  }));

test("a call that is written down and never happens is a warning", () =>
  finds(system({ calls: [{ labels: { a: "web", b: "pay" }, value: 1 }] }), [/^warning .*pay -> bank is written down and was not seen/]));

test("alerts and runbooks have to match both ways", () =>
  finds(system({}, [rule("Renamed")]), [/the alert Renamed can fire and has no runbook/, /is for the alert Errors, which no longer exists/]));

test("the signal table marks what is outside normal and what can't be read", async () => {
  const shown = await lookAtSignals(loadContext(write()), system({ "errors(web)": [], "errors(pay)": one(40) }));
  assert.match(shown, /^web +errors +\? +up to 1 +its query finds nothing$/m);
  assert.match(shown, /^pay +errors +40 +up to 1 +OUTSIDE NORMAL$/m);
});

test("an unknown service is refused by name", () =>
  assert.rejects(lookAtSignals(loadContext(write()), system(), "nope"), /no page for "nope"/));

test("a firing alert comes with its runbook", () => {
  const context = loadContext(write());
  assert.equal(lookAtAlerts(context, [rule("Errors")]), "No alert is firing.");
  assert.match(lookAtAlerts(context, [rule("Errors", "firing")]), /Errors: firing\n  Something is wrong\n  runbook: context\/runbooks\/errors\.md/);
});

test("a draft holds what was measured and leaves the rest to people", async () => {
  const reader = system({
    services: ["web", "pay", "gift"].map((name) => ({ labels: { name }, value: 1 })),
    calls: [{ labels: { a: "web", b: "gift" }, value: 1 }, { labels: { a: "gift", b: "bank" }, value: 1 }],
    "errors(gift)": one(0),
    "requests(gift)": [],
  });
  const page = await draftService(loadContext(write()), reader, "gift", "2026-12-31");
  assert.match(page, /owner: TODO/);
  assert.match(page, /calls:\n  - bank/);
  assert.match(page, /Called by: web\./);
  assert.match(page, /requests: left out, because its query finds nothing/);
  const context = loadContext(write({ "services/gift.md": page }));
  assert.deepEqual(context.findings, []);
  await assert.rejects(draftService(loadContext(write()), reader, "nope", "2026-12-31"), /What is: gift, pay, web/);
});
