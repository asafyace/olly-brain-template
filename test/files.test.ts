import assert from "node:assert/strict";
import { resolve } from "node:path";
import { test } from "node:test";
import { loadContext } from "../src/context.ts";
import { checkFiles } from "../src/static.ts";
import { runbook, service, write } from "./helpers.ts";

const NOW = new Date("2026-12-31T12:00:00Z");
const check = (changes: Record<string, string | undefined> = {}) => checkFiles(loadContext(write(changes)), NOW).map((f) => `${f.level} ${f.file}: ${f.message}`);
const finds = (changes: Record<string, string | undefined>, pattern: RegExp) => {
  const found = check(changes);
  assert.equal(found.length, 1, found.join("\n"));
  assert.match(found[0]!, pattern);
};

test("a complete context has nothing to report", () => assert.deepEqual(check(), []));

test("the context in this repository is complete", () => {
  assert.deepEqual(checkFiles(loadContext(resolve("context")), NOW), []);
});

test("a misspelt name is an error, not silence", () =>
  finds({ "services/pay.md": service("pay", { calls: "[bank]", extra: "queit: true" }) }, /"queit", which is not a known name/));

test("a page without front matter is one error, and nobody else is blamed for it", () =>
  finds({ "services/pay.md": "Just words.\n" }, /pay\.md: has no front matter/));

test("broken YAML names the file instead of crashing", () => {
  const found = check({ "runbooks/errors.md": "---\nalert: [\n---\n" });
  assert.equal(found.length, 1);
  assert.match(found[0]!, /^error context\/runbooks\/errors\.md: /);
});

test("the file name has to be the service name", () => {
  const found = check({ "services/pay.md": undefined, "services/payment.md": service("pay", { calls: "[bank]" }) });
  assert.match(found[0]!, /should be called pay\.md/);
});

test("a call to something nobody described is an error", () =>
  finds({ "services/pay.md": service("pay", { calls: "[bank, ledger]" }) }, /calls "ledger", which has no page/));

test("a service nobody owns is an error", () => finds({ "services/pay.md": service("pay", { owner: "unknown" }) }, /no real owner/));

test("an unfinished page is a warning until every TODO is gone", () =>
  finds({ "services/pay.md": service("pay", { text: "TODO: what it does. TODO: who calls it." }) }, /^warning .*still has 2 TODOs/));

test("a normal range needs an end, and the ends in the right order", () => {
  const signals = (normal: string) => `[{ name: errors, question: q, query: q, normal: ${normal} }]`;
  assert.match(check({ "services/pay.md": service("pay", { signals: signals("{}") }) })[0]!, /needs a min, a max or both/);
  assert.match(check({ "services/pay.md": service("pay", { signals: signals("{ min: 5, max: 1 }") }) })[0]!, /min above its max/);
});

test("a runbook that points at a signal that is gone is an error", () =>
  finds({ "runbooks/errors.md": runbook("Errors", "web", "web/errors, pay/speed") }, /look at "pay\/speed"/));

test("two runbooks for one alert are an error", () =>
  finds({ "runbooks/z.md": runbook("Errors", "web", "web/errors") }, /z\.md: is the second runbook/));

test("an incident about a service that is gone is an error", () =>
  finds({ "incidents/one.md": `---\ntitle: t\ndate: "2026-01-01"\nservices: [old]\n---\n` }, /names the service "old"/));

test("a link to a file that is gone is an error, and a web address is left alone", () => {
  finds({ "system.md": "[gone](services/gone.md)" }, /links to services\/gone\.md/);
  assert.deepEqual(check({ "system.md": "[web](https://example.com/x) and [here](#there)" }), []);
});

test("advice that nobody reread for a long time is a warning", () =>
  finds({ "services/pay.md": service("pay", { reviewed: "2026-01-01" }) }, /^warning .*last reviewed 364 days ago/));

test("a date that is no date, or in the future, is an error", () => {
  finds({ "services/pay.md": service("pay", { reviewed: "last week" }) }, /should be a date/);
  finds({ "services/pay.md": service("pay", { reviewed: "2027-06-01" }) }, /in the future/);
});

test("secrets and email addresses are caught before a model reads them", () => {
  // Put together here, so that this file holds nothing that looks like a secret.
  const cases: [string, RegExp][] = [
    ["-----BEGIN " + "PRIVATE KEY-----", /a private key/],
    ["AKIA" + "ABCDEFGHIJKLMNOP", /an AWS access key/],
    ["ghp_" + "a1".repeat(18), /a GitHub token/],
    ["password" + ": hunter2hunter2", /a password or key/],
    ["postgres://" + "admin:hunter2@db/shop", /a login inside an address/],
    ["Ask someone" + "@" + "example.com", /an email address/],
  ];
  for (const [text, pattern] of cases) finds({ "services/pay.md": service("pay", { calls: "[bank]", text }) }, pattern);
});

test("saying where a password is kept is fine", () =>
  assert.deepEqual(check({ "services/pay.md": service("pay", { calls: "[bank]", text: "The password is in the vault. Set token: $TOKEN first." }) }), []));

test("a context that outgrew its budget is an error", () => finds({ "system.md": "word ".repeat(600) }, /more than the 500 you allow/));
