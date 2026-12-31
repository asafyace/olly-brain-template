import type { AlertRule, Backend, Sample, Span } from "./backend.ts";
import type { Context } from "./context.ts";
import { readAll, show, showNormal, type Reader } from "./live.ts";

export function table(rows: string[][]): string {
  const widths = rows[0]!.map((_, column) => Math.max(...rows.map((row) => row[column]!.length)));
  return rows.map((row) => row.map((cell, i) => cell.padEnd(widths[i]!)).join("  ").trimEnd()).join("\n");
}

export async function lookAtSignals(context: Context, backend: Reader, service?: string): Promise<string> {
  if (service && !context.services.some((s) => s.service === service)) throw new Error(`There is no page for "${service}"`);
  const readings = await readAll(context, backend, service);
  return table([
    ["service", "signal", "now", "normal", ""],
    ...readings.map((r) => [
      r.service,
      r.signal.name,
      "problem" in r ? "?" : show(r.value, r.signal.unit),
      showNormal(r.signal),
      "problem" in r ? r.problem : r.ok ? "" : "OUTSIDE NORMAL",
    ]),
  ]);
}

export function lookAtAlerts(context: Context, rules: AlertRule[]): string {
  const active = rules.filter((rule) => rule.state !== "inactive");
  if (!active.length) return "No alert is firing.";
  return active
    .map((rule) => {
      const runbook = context.runbooks.find((r) => r.alert === rule.name);
      const lines = [`${rule.name}: ${rule.state}`];
      if (rule.annotations.summary) lines.push(`  ${rule.annotations.summary}`);
      lines.push(`  runbook: ${runbook?.file ?? "none"}`);
      return lines.join("\n");
    })
    .join("\n");
}

export function lookAtSamples(samples: Sample[]): string {
  if (!samples.length) return "The query finds nothing.";
  return samples
    .slice(0, 50)
    .map(({ labels, value }) => `${Object.entries(labels).map(([k, v]) => `${k}=${v}`).join(" ") || "value"}: ${value}`)
    .join("\n");
}

const ms = (value: number) => (value >= 1000 ? `${(value / 1000).toFixed(2)} s` : `${Math.round(value)} ms`);

/** A trace as a tree. Equal children in a row become one line, because thirty of the same thing is the finding. */
export function tree(spans: Span[]): string {
  const ids = new Set(spans.map((s) => s.id));
  const childrenOf = (id: string | undefined) =>
    spans.filter((s) => (id === undefined ? !s.parent || !ids.has(s.parent) : s.parent === id)).sort((a, b) => a.startMs - b.startMs);
  const hasChildren = (span: Span) => spans.some((s) => s.parent === span.id);
  const lines: string[] = [];

  const walk = (span: Span | undefined, depth: number) => {
    const children = childrenOf(span?.id);
    for (let i = 0; i < children.length; ) {
      const child = children[i]!;
      let end = i + 1;
      const same = (other: Span | undefined) =>
        other && other.name === child.name && other.service === child.service && other.error === child.error && !hasChildren(other) && !hasChildren(child);
      while (same(children[end])) end++;
      const group = children.slice(i, end);
      const total = group.reduce((sum, s) => sum + s.durationMs, 0);
      const times = group.length > 1 ? ` x${group.length}, together ${ms(total)}` : ` ${ms(child.durationMs)}`;
      lines.push(`${"  ".repeat(depth)}${child.service}: ${child.name}${times}${child.error ? `  FAILED: ${child.error}` : ""}`);
      if (group.length === 1) walk(child, depth + 1);
      i = end;
    }
  };
  walk(undefined, 0);
  return lines.join("\n");
}

export async function lookAtTrace(backend: Backend, service: string, which: "failed" | "slowest", minutes: number): Promise<string> {
  const traces = await backend.traces(service, { errors: which === "failed", minutes });
  if (!traces.length) return `No ${which === "failed" ? "failed " : ""}trace of ${service} in the last ${minutes} minutes.`;
  const length = (spans: Span[]) => Math.max(...spans.map((s) => s.startMs + s.durationMs)) - Math.min(...spans.map((s) => s.startMs));
  const slowest = traces.reduce((a, b) => (length(b.spans) > length(a.spans) ? b : a));
  return `The slowest of ${traces.length} ${which === "failed" ? "failed " : ""}traces of ${service} in the last ${minutes} minutes (${slowest.id}):\n${tree(slowest.spans)}`;
}
