import { existsSync, readdirSync, readFileSync } from "node:fs";
import { basename, join, relative } from "node:path";
import { parse } from "yaml";

/** Something the check found. An error means the context is wrong, a warning means somebody should look. */
export interface Finding {
  level: "error" | "warning";
  file: string;
  message: string;
}

export interface Signal {
  name: string;
  question: string;
  query: string;
  normal: { min?: number; max?: number };
  unit?: string;
}

export interface Service {
  file: string;
  service: string;
  owner: string;
  tier: string;
  reviewed: string;
  calls: string[];
  /** Set this for a service that is often idle, so silence does not count as "gone". */
  quiet: boolean;
  signals: Signal[];
}

export interface Runbook {
  file: string;
  alert: string;
  service: string;
  reviewed: string;
  /** Signals to read first, written as "service/signal name". */
  look_at: string[];
}

export interface Config {
  prometheus: string;
  jaeger?: string;
  /** Things your services call that you don't run, such as a bank or a mail provider. */
  external: string[];
  /** Names that show up in the telemetry and are not services of yours. */
  ignore: string[];
  seen_services: { query: string; label: string };
  seen_calls: { query: string; from: string; to: string };
  draft_signals: Signal[];
  max_words: number;
  review_after_days: number;
}

export interface Context {
  root: string;
  config: Config;
  services: Service[];
  runbooks: Runbook[];
  /** Pages that exist and can't be used until they are fixed. Nothing else should be reported as missing because of them. */
  broken: Set<string>;
  /** Every Markdown file, with its text after the front matter. */
  pages: { file: string; text: string; raw: string }[];
  findings: Finding[];
}

type Shape = Record<string, { type: "string" | "number" | "boolean" | "list" | "object"; optional?: boolean }>;

const SERVICE: Shape = {
  service: { type: "string" },
  owner: { type: "string" },
  tier: { type: "string" },
  reviewed: { type: "string" },
  calls: { type: "list" },
  quiet: { type: "boolean", optional: true },
  signals: { type: "list" },
};
const SIGNAL: Shape = {
  name: { type: "string" },
  question: { type: "string" },
  query: { type: "string" },
  normal: { type: "object" },
  unit: { type: "string", optional: true },
};
const NORMAL: Shape = { min: { type: "number", optional: true }, max: { type: "number", optional: true } };
const RUNBOOK: Shape = {
  alert: { type: "string" },
  service: { type: "string" },
  reviewed: { type: "string" },
  look_at: { type: "list" },
};
const INCIDENT: Shape = { title: { type: "string" }, date: { type: "string" }, services: { type: "list" } };
const CONFIG: Shape = {
  prometheus: { type: "string" },
  jaeger: { type: "string", optional: true },
  external: { type: "list" },
  ignore: { type: "list" },
  seen_services: { type: "object" },
  seen_calls: { type: "object" },
  draft_signals: { type: "list" },
  max_words: { type: "number" },
  review_after_days: { type: "number" },
};

function typeOf(value: unknown): string {
  if (Array.isArray(value)) return "list";
  return value === null ? "nothing" : typeof value;
}

/** Says what is missing, misspelt or of the wrong type. Unknown names are errors because they are usually typos. */
function shapeProblems(value: unknown, shape: Shape, where: string): string[] {
  if (typeOf(value) !== "object") return [`${where} should be a set of names and values`];
  const object = value as Record<string, unknown>;
  const problems: string[] = [];
  for (const [key, rule] of Object.entries(shape)) {
    const found = object[key];
    if (found === undefined) {
      if (!rule.optional) problems.push(`${where} has no "${key}"`);
    } else if (typeOf(found) !== rule.type) {
      problems.push(`"${key}" in ${where} should be a ${rule.type}, not ${typeOf(found)}`);
    } else if (rule.type === "string" && !(found as string).trim()) {
      problems.push(`"${key}" in ${where} is empty`);
    }
  }
  for (const key of Object.keys(object)) {
    if (!(key in shape)) problems.push(`${where} has "${key}", which is not a known name`);
  }
  return problems;
}

function signalProblems(value: unknown, where: string): string[] {
  const problems = shapeProblems(value, SIGNAL, where);
  if (problems.length) return problems;
  const { normal } = value as Signal;
  problems.push(...shapeProblems(normal, NORMAL, `"normal" in ${where}`));
  if (normal.min === undefined && normal.max === undefined) problems.push(`"normal" in ${where} needs a min, a max or both`);
  if (normal.min !== undefined && normal.max !== undefined && normal.min > normal.max) {
    problems.push(`"normal" in ${where} has a min above its max`);
  }
  return problems;
}

export function splitFrontMatter(raw: string): { matter: string | undefined; text: string } {
  const found = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?/.exec(raw);
  return found ? { matter: found[1], text: raw.slice(found[0].length) } : { matter: undefined, text: raw };
}

function readYaml(text: string): { value: unknown; problem?: string } {
  try {
    return { value: parse(text) };
  } catch (error) {
    return { value: undefined, problem: (error as Error).message.split("\n")[0] };
  }
}

export function loadContext(folder: string): Context {
  const findings: Finding[] = [];
  const pages: Context["pages"] = [];
  const services: Service[] = [];
  const runbooks: Runbook[] = [];
  const broken = new Set<string>();
  const name = (path: string) => relative(join(folder, ".."), path);
  const fail = (file: string, message: string) => findings.push({ level: "error", file, message });

  const configPath = join(folder, "config.yaml");
  if (!existsSync(configPath)) throw new Error(`There is no ${configPath}`);
  const { value: config, problem } = readYaml(readFileSync(configPath, "utf8"));
  const configProblems = problem ? [problem] : shapeProblems(config, CONFIG, "the config");
  if (!configProblems.length) {
    const { seen_services, seen_calls, draft_signals } = config as Config;
    const text = { type: "string" } as const;
    configProblems.push(...shapeProblems(seen_services, { query: text, label: text }, `"seen_services"`));
    configProblems.push(...shapeProblems(seen_calls, { query: text, from: text, to: text }, `"seen_calls"`));
    for (const [i, signal] of draft_signals.entries()) configProblems.push(...signalProblems(signal, `draft signal ${i + 1}`));
  }
  if (configProblems.length) throw new Error(`${name(configPath)}: ${configProblems.join("; ")}`);

  const read = (path: string) => {
    const raw = readFileSync(path, "utf8");
    const { matter, text } = splitFrontMatter(raw);
    const file = name(path);
    pages.push({ file, text, raw });
    return { file, matter };
  };
  const inFolder = (sub: string) => {
    const path = join(folder, sub);
    return existsSync(path) ? readdirSync(path).filter((f) => f.endsWith(".md")).sort().map((f) => join(path, f)) : [];
  };

  if (existsSync(join(folder, "system.md"))) read(join(folder, "system.md"));
  else fail(name(join(folder, "system.md")), "is missing: it is the page an agent reads first");

  const readAll = (sub: string, shape: Shape, keep: (value: Record<string, unknown>, file: string) => void) => {
    for (const path of inFolder(sub)) {
      const { file, matter } = read(path);
      if (matter === undefined) {
        fail(file, "has no front matter (the part between two --- lines at the top)");
        broken.add(basename(file, ".md"));
        continue;
      }
      const { value, problem: yamlProblem } = readYaml(matter);
      const problems = yamlProblem ? [yamlProblem] : shapeProblems(value, shape, "the front matter");
      if (problems.length) {
        problems.forEach((message) => fail(file, message));
        broken.add(basename(file, ".md"));
      } else keep(value as Record<string, unknown>, file);
    }
  };

  readAll("services", SERVICE, (value, file) => {
    const signals: Signal[] = [];
    for (const [i, signal] of (value.signals as unknown[]).entries()) {
      const label = (signal as Signal | null)?.name ?? i + 1;
      const problems = signalProblems(signal, `signal "${label}"`);
      if (problems.length) {
        problems.forEach((message) => fail(file, message));
        broken.add(basename(file, ".md"));
      } else signals.push(signal as Signal);
    }
    services.push({ ...(value as unknown as Service), quiet: value.quiet === true, signals, file });
    if (value.service !== basename(file, ".md")) fail(file, `describes "${value.service}", so the file should be called ${value.service}.md`);
  });
  readAll("runbooks", RUNBOOK, (value, file) => runbooks.push({ ...(value as unknown as Runbook), file }));
  readAll("incidents", INCIDENT, (value, file) => {
    for (const service of value.services as string[]) {
      if (!services.some((s) => s.service === service) && !broken.has(service)) fail(file, `names the service "${service}", which has no page`);
    }
  });

  return { root: folder, config: config as Config, services, runbooks, broken, pages, findings };
}
