import type { AlertRule, Sample } from "./backend.ts";
import type { Context, Finding, Signal } from "./context.ts";

export interface Reader {
  query(query: string): Promise<Sample[]>;
  alerts(): Promise<AlertRule[]>;
}

export type Reading =
  | { service: string; signal: Signal; value: number; ok: boolean }
  | { service: string; signal: Signal; problem: string };

export async function read(backend: Reader, service: string, signal: Signal): Promise<Reading> {
  let samples: Sample[];
  try {
    samples = await backend.query(signal.query);
  } catch (error) {
    return { service, signal, problem: `its query fails: ${(error as Error).message}` };
  }
  if (samples.length === 0) return { service, signal, problem: "its query finds nothing" };
  if (samples.length > 1) return { service, signal, problem: `its query gives ${samples.length} numbers instead of one` };
  const value = samples[0]!.value;
  if (!Number.isFinite(value)) return { service, signal, problem: `its query gives ${value}, which usually means there was no traffic` };
  const { min = -Infinity, max = Infinity } = signal.normal;
  return { service, signal, value, ok: value >= min && value <= max };
}

export function readAll(context: Context, backend: Reader, only?: string): Promise<Reading[]> {
  const wanted = context.services.filter((s) => !only || s.service === only);
  return Promise.all(wanted.flatMap((s) => s.signals.map((signal) => read(backend, s.service, signal))));
}

export function show(value: number, unit = ""): string {
  const digits = Math.abs(value) >= 100 ? 0 : Math.abs(value) >= 1 ? 1 : 3;
  return `${Number(value.toFixed(digits))}${unit && ` ${unit}`}`;
}

export function showNormal({ normal, unit }: Signal): string {
  if (normal.min === undefined) return `up to ${show(normal.max!, unit)}`;
  if (normal.max === undefined) return `at least ${show(normal.min, unit)}`;
  return `${show(normal.min)} to ${show(normal.max, unit)}`;
}

export async function seen(context: Context, backend: Reader): Promise<{ services: Set<string>; calls: Set<string> }> {
  const { seen_services, seen_calls, ignore } = context.config;
  const [services, calls] = await Promise.all([backend.query(seen_services.query), backend.query(seen_calls.query)]);
  const keep = (name: string | undefined): name is string => Boolean(name) && !ignore.includes(name!);
  return {
    services: new Set(services.map((s) => s.labels[seen_services.label]).filter(keep)),
    calls: new Set(
      calls
        .map((s) => [s.labels[seen_calls.from], s.labels[seen_calls.to]] as const)
        .filter(([from, to]) => keep(from) && keep(to))
        .map(([from, to]) => `${from} -> ${to}`),
    ),
  };
}

/** Compares what the context says with what the system does right now. */
export async function checkLive(context: Context, backend: Reader): Promise<Finding[]> {
  const findings: Finding[] = [];
  const add = (level: Finding["level"], file: string, message: string) => findings.push({ level, file, message });
  const { services, runbooks, broken } = context;
  const fileOf = (name: string) => services.find((s) => s.service === name)?.file;

  const [readings, now, rules] = await Promise.all([readAll(context, backend), seen(context, backend), backend.alerts()]);

  for (const reading of readings) {
    const service = services.find((s) => s.service === reading.service)!;
    if ("problem" in reading) {
      // An idle service has nothing to show, and that is not the page's fault.
      if (!(service.quiet && !now.services.has(service.service))) add("error", service.file, `signal "${reading.signal.name}": ${reading.problem}`);
    } else if (!reading.ok) {
      const { signal, value } = reading;
      add("warning", service.file, `signal "${signal.name}" is ${show(value, signal.unit)}, and normal is ${showNormal(signal)}: an incident, or a new normal`);
    }
  }

  for (const name of now.services) {
    if (!fileOf(name) && !broken.has(name)) add("error", "context/services", `"${name}" is running and has no page: npm run draft -- ${name}`);
  }
  for (const { service, file, quiet } of services) {
    if (!quiet && !now.services.has(service)) add("error", file, `"${service}" has a page and shows no sign of life`);
  }

  const written = new Set(services.flatMap((s) => s.calls.map((callee) => `${s.service} -> ${callee}`)));
  for (const call of now.calls) {
    if (!written.has(call)) add("error", fileOf(call.split(" -> ")[0]!) ?? "context/services", `${call} happens and is not written down`);
  }
  for (const call of written) {
    const caller = services.find((s) => s.service === call.split(" -> ")[0])!;
    if (!now.calls.has(call) && now.services.has(caller.service)) add("warning", caller.file, `${call} is written down and was not seen`);
  }

  const alertNames = new Set(rules.map((rule) => rule.name));
  for (const alert of alertNames) {
    if (!runbooks.some((r) => r.alert === alert)) add("error", "context/runbooks", `the alert ${alert} can fire and has no runbook`);
  }
  for (const { alert, file } of runbooks) {
    if (!alertNames.has(alert)) add("error", file, `is for the alert ${alert}, which no longer exists`);
  }
  return findings;
}
