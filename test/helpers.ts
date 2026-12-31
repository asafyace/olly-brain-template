import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";

const CONFIG = `
prometheus: http://prometheus.test
external: [bank]
ignore: [user]
seen_services: { query: services, label: name }
seen_calls: { query: calls, from: a, to: b }
draft_signals:
  - { name: errors, question: Does it fail?, query: "errors({service})", normal: { max: 1 } }
  - { name: requests, question: Is it used?, query: "requests({service})", normal: { min: 1 } }
max_words: 500
review_after_days: 100
`;

export function service(name: string, options: { calls?: string; extra?: string; signals?: string; owner?: string; reviewed?: string; text?: string } = {}): string {
  return `---
service: ${name}
owner: ${options.owner ?? "a team"}
tier: high
reviewed: "${options.reviewed ?? "2026-12-01"}"
calls: ${options.calls ?? "[]"}
${options.extra ?? ""}
signals: ${options.signals ?? `[{ name: errors, question: Does it fail?, query: "errors(${name})", normal: { max: 1 } }]`}
---
${options.text ?? "What it does."}
`;
}

export const runbook = (alert: string, about: string, look: string) =>
  `---\nalert: ${alert}\nservice: ${about}\nreviewed: "2026-12-01"\nlook_at: [${look}]\n---\nSteps.\n`;

/** A complete, correct context. Each test breaks one thing in it. */
export function write(changes: Record<string, string | undefined> = {}): string {
  const files: Record<string, string | undefined> = {
    "config.yaml": CONFIG,
    "system.md": "See [the web page](services/web.md).\n",
    "services/web.md": service("web", { calls: "[pay]" }),
    "services/pay.md": service("pay", { calls: "[bank]" }),
    "runbooks/errors.md": runbook("Errors", "web", "web/errors, pay/errors"),
    ...changes,
  };
  const folder = join(mkdtempSync(join(tmpdir(), "context-")), "context");
  for (const [file, text] of Object.entries(files)) {
    if (text === undefined) continue;
    mkdirSync(dirname(join(folder, file)), { recursive: true });
    writeFileSync(join(folder, file), text);
  }
  return folder;
}
