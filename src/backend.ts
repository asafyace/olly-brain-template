import type { Config } from "./context.ts";

export interface Sample {
  labels: Record<string, string>;
  value: number;
}

export interface AlertRule {
  name: string;
  state: string;
  labels: Record<string, string>;
  annotations: Record<string, string>;
}

export interface Span {
  id: string;
  parent: string | undefined;
  service: string;
  name: string;
  startMs: number;
  durationMs: number;
  error: string | undefined;
}

/** Only ever reads. Nothing here can change the system, and that is on purpose. */
export class Backend {
  private config: Config;
  private headers: Record<string, string>;

  constructor(config: Config, env: NodeJS.ProcessEnv = process.env) {
    this.config = { ...config, prometheus: env.PROMETHEUS_URL || config.prometheus, jaeger: env.JAEGER_URL || config.jaeger };
    this.headers = env.CONTEXT_TOKEN ? { Authorization: `Bearer ${env.CONTEXT_TOKEN}` } : {};
  }

  private async get(base: string, path: string, params: Record<string, string>): Promise<any> {
    const url = new URL(base.replace(/\/$/, "") + path);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    let response: Response;
    try {
      response = await fetch(url, { headers: this.headers, signal: AbortSignal.timeout(15_000) });
    } catch {
      throw new Error(`Nothing answered at ${base}`);
    }
    const body: any = await response.json().catch(() => undefined);
    if (!response.ok || body === undefined) throw new Error(body?.error ?? `${base} answered ${response.status}`);
    return body;
  }

  async query(query: string): Promise<Sample[]> {
    const { data } = await this.get(this.config.prometheus, "/api/v1/query", { query });
    if (data.resultType === "scalar") return [{ labels: {}, value: Number(data.result[1]) }];
    if (data.resultType !== "vector") throw new Error(`gives a ${data.resultType}, and only single values work here`);
    return data.result.map((r: any) => ({ labels: r.metric, value: Number(r.value[1]) }));
  }

  async alerts(): Promise<AlertRule[]> {
    const { data } = await this.get(this.config.prometheus, "/api/v1/rules", { type: "alert" });
    return data.groups.flatMap((group: any) =>
      group.rules.map((rule: any) => ({ name: rule.name, state: rule.state, labels: rule.labels ?? {}, annotations: rule.annotations ?? {} })),
    );
  }

  /** The traces of one service from the last few minutes, each as a list of spans. */
  async traces(service: string, options: { errors: boolean; minutes: number }): Promise<{ id: string; spans: Span[] }[]> {
    if (!this.config.jaeger) throw new Error(`There is no "jaeger" address in the config`);
    const params: Record<string, string> = { service, limit: "50", lookback: `${options.minutes}m` };
    const end = Date.now() * 1000;
    params.end = String(end);
    params.start = String(end - options.minutes * 60_000_000);
    if (options.errors) params.tags = JSON.stringify({ error: "true" });
    const { data } = await this.get(this.config.jaeger, "/api/traces", params);
    return (data ?? []).map((trace: any) => ({
      id: trace.traceID,
      spans: trace.spans.map((span: any): Span => {
        const tag = (key: string) => span.tags?.find((t: any) => t.key === key)?.value;
        const failed = tag("error") === true || tag("error") === "true" || tag("otel.status_code") === "ERROR";
        return {
          id: span.spanID,
          parent: span.references?.find((r: any) => r.refType === "CHILD_OF")?.spanID,
          service: trace.processes[span.processID]?.serviceName ?? "unknown",
          name: span.operationName,
          startMs: span.startTime / 1000,
          durationMs: span.duration / 1000,
          error: failed ? String(tag("otel.status_description") ?? "failed") : undefined,
        };
      }),
    }));
  }
}
