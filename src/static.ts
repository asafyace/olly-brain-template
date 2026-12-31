import { existsSync } from "node:fs";
import { dirname, join } from "node:path";
import type { Context, Finding } from "./context.ts";

const DAY = 24 * 60 * 60 * 1000;

// Everything in the context is meant to be sent to a model, so none of this belongs in it.
const PRIVATE: [string, RegExp][] = [
  ["a private key", /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ["an AWS access key", /\b(?:AKIA|ASIA)[A-Z0-9]{16}\b/],
  ["a GitHub token", /\bgh[pousr]_[A-Za-z0-9]{30,}\b/],
  ["a signed token", /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}/],
  ["a password or key", /\b(?:password|passwd|secret|api[_-]?key|token)\s*[:=]\s*["']?[^\s"'<{$]{8,}/i],
  ["a login inside an address", /\b[a-z][a-z0-9+.-]*:\/\/[^\s/:@]+:[^\s/@]+@/i],
  ["an email address", /\b[\w.+-]+@[\w-]+\.[a-z]{2,}\b/i],
];

export function words(text: string): number {
  return text.split(/\s+/).filter(Boolean).length;
}

/** Everything that can be checked by reading the files, with no system running. */
export function checkFiles(context: Context, now = new Date()): Finding[] {
  const { config, services, runbooks, broken, pages, root } = context;
  const findings = [...context.findings];
  const add = (level: Finding["level"], file: string, message: string) => findings.push({ level, file, message });
  const known = new Set([...services.map((s) => s.service), ...broken]);

  const signalNames = new Set<string>();
  for (const service of services) {
    if (/^(todo|unknown|tbd)$/i.test(service.owner)) add("error", service.file, "has no real owner yet, and an agent can't page nobody");
    if (!service.signals.length) add("error", service.file, "has no signals, so an agent can't tell whether it is healthy");
    for (const signal of service.signals) {
      const full = `${service.service}/${signal.name}`;
      if (signalNames.has(full)) add("error", service.file, `has two signals called "${signal.name}"`);
      signalNames.add(full);
    }
    for (const callee of service.calls) {
      if (!known.has(callee) && !config.external.includes(callee)) {
        add("error", service.file, `calls "${callee}", which has no page and is not in "external" in the config`);
      }
    }
  }

  const alerts = new Set<string>();
  for (const runbook of runbooks) {
    if (alerts.has(runbook.alert)) add("error", runbook.file, `is the second runbook for the alert ${runbook.alert}`);
    alerts.add(runbook.alert);
    if (!known.has(runbook.service)) add("error", runbook.file, `is about "${runbook.service}", which has no page`);
    for (const signal of runbook.look_at) {
      if (!signalNames.has(signal) && !broken.has(signal.split("/")[0]!)) add("error", runbook.file, `says to look at "${signal}", which is not a signal on any service page`);
    }
  }

  // A machine can check numbers and names. It can't check advice, so people have to reread that now and then.
  for (const { file, reviewed } of [...services, ...runbooks]) {
    const date = /^\d{4}-\d{2}-\d{2}$/.test(reviewed) ? Date.parse(`${reviewed}T00:00:00Z`) : NaN;
    if (Number.isNaN(date)) add("error", file, `"reviewed" should be a date like 2026-12-31`);
    else if (date > now.getTime() + DAY) add("error", file, `"reviewed" is in the future`);
    else {
      const age = Math.floor((now.getTime() - date) / DAY);
      if (age > config.review_after_days) add("warning", file, `was last reviewed ${age} days ago`);
    }
  }

  for (const { file, text, raw } of pages) {
    const open = raw.match(/\bTODO\b/g)?.length ?? 0;
    if (open) add("warning", file, `still has ${open === 1 ? "one TODO" : `${open} TODOs`}`);
    for (const [, target] of text.matchAll(/\]\(([^)\s]+)\)/g)) {
      if (!target || /^(?:[a-z][a-z0-9+.-]*:|#)/i.test(target)) continue;
      const path = join(root, "..", dirname(file), target.split("#")[0]!);
      if (!existsSync(path)) add("error", file, `links to ${target}, which does not exist`);
    }
    for (const [what, pattern] of PRIVATE) {
      if (pattern.test(raw)) add("error", file, `seems to contain ${what}, and all of this is sent to a model`);
    }
  }

  const total = pages.reduce((sum, page) => sum + words(page.raw), 0);
  if (total > config.max_words) {
    add("error", "context", `is ${total} words, more than the ${config.max_words} you allow: cut what an agent would not miss`);
  }
  return findings;
}
