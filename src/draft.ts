import { stringify } from "yaml";
import type { Context, Signal } from "./context.ts";
import { read, seen, show, type Reader } from "./live.ts";

/** Room above what was measured, so a normal day doesn't look like an incident. Rounded, because it is only a guess. */
export function roomy(value: number, factor: number): number {
  return Number((value * factor).toPrecision(1));
}

/** Starts a service page from what the telemetry already shows. The parts only people know stay TODO, and the check refuses them. */
export async function draftService(context: Context, backend: Reader, service: string, today: string): Promise<string> {
  const now = await seen(context, backend);
  if (!now.services.has(service)) {
    throw new Error(`"${service}" is not in the telemetry. What is: ${[...now.services].sort().join(", ") || "nothing"}`);
  }
  const signals: Signal[] = [];
  const measured: string[] = [];
  for (const template of context.config.draft_signals) {
    const signal = { ...template, query: template.query.replaceAll("{service}", service) };
    const reading = await read(backend, service, signal);
    if ("problem" in reading) {
      measured.push(`* ${signal.name}: left out, because ${reading.problem}`);
      continue;
    }
    const { min, max } = template.normal;
    const normal: Signal["normal"] = {};
    if (min !== undefined) normal.min = Math.min(min, roomy(reading.value, 0.3));
    if (max !== undefined) normal.max = Math.max(max, roomy(reading.value, 2));
    signals.push({ ...signal, normal });
    measured.push(`* ${signal.name}: ${show(reading.value, signal.unit)}`);
  }
  const calls = [...now.calls].filter((c) => c.startsWith(`${service} -> `)).map((c) => c.split(" -> ")[1]!);
  const callers = [...now.calls].filter((c) => c.endsWith(` -> ${service}`)).map((c) => c.split(" -> ")[0]!);
  const matter = stringify({ service, owner: "TODO", tier: "TODO", reviewed: today, calls: calls.sort(), signals }, { lineWidth: 0 });
  return `---
${matter}---

# ${service}

TODO: what it does, in two sentences, and what a customer notices when it breaks.

Called by: ${callers.sort().join(", ") || "nobody that was seen"}.

## What the numbers don't say

TODO: the thing you would tell a colleague on their first night on call.

<!--
Measured when this was drafted. The "normal" ranges above are guesses from one moment, so set them yourself:
${measured.join("\n")}
-->
`;
}
