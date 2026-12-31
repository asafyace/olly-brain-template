import { existsSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs } from "node:util";
import { Backend } from "./backend.ts";
import { loadContext, type Finding } from "./context.ts";
import { draftService } from "./draft.ts";
import { checkLive } from "./live.ts";
import { lookAtAlerts, lookAtSamples, lookAtSignals, lookAtTrace } from "./look.ts";
import { checkFiles, words } from "./static.ts";

const HELP = `
npm run check                          Are the files complete, consistent and free of secrets?
npm run check:live                     Is what they say still true of the running system?

npm run look -- alerts                 What is firing, and which runbook goes with it
npm run look -- signals [service]      Every signal: its value now and what is normal
npm run look -- trace <service>        The slowest failed trace, as a tree
npm run look -- trace <service> --slowest   The slowest trace, failed or not
npm run look -- query '<PromQL>'       Any other question

npm run draft -- <service>             Start a page from what the telemetry shows

Options: --context <folder> (default: context), --minutes <n> for traces (default: 5)
`.trim();

function report(findings: Finding[], summary: string): number {
  const errors = findings.filter((f) => f.level === "error").length;
  const warnings = findings.length - errors;
  for (const { level, file, message } of findings.sort((a, b) => a.level.localeCompare(b.level) || a.file.localeCompare(b.file))) {
    console.log(`${level.padEnd(7)}  ${file}: ${message}`);
  }
  if (findings.length) console.log();
  const count = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
  console.log(`${summary}: ${count(errors, "error")}, ${count(warnings, "warning")}`);
  return errors ? 1 : 0;
}

async function main(): Promise<number> {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      live: { type: "boolean", default: false },
      slowest: { type: "boolean", default: false },
      minutes: { type: "string", default: "5" },
      context: { type: "string", default: "context" },
      help: { type: "boolean", short: "h", default: false },
    },
  });
  const [command, what, name] = positionals;
  if (values.help || !command) {
    console.log(HELP);
    return values.help ? 0 : 2;
  }
  const minutes = Number(values.minutes);
  if (!(minutes > 0)) throw new Error("--minutes should be a number above zero");
  const folder = resolve(values.context);
  const context = loadContext(folder);
  const backend = new Backend(context.config);

  if (command === "check") {
    const findings = checkFiles(context);
    const size = `${context.services.length} services, ${context.runbooks.length} runbooks, ${context.pages.reduce((n, p) => n + words(p.raw), 0)} words`;
    if (!values.live) return report(findings, `Files checked (${size})`);
    findings.push(...(await checkLive(context, backend)));
    return report(findings, `Checked against the running system (${size})`);
  }
  if (command === "look") {
    if (what === "alerts") console.log(lookAtAlerts(context, await backend.alerts()));
    else if (what === "signals") console.log(await lookAtSignals(context, backend, name));
    else if (what === "trace" && name) console.log(await lookAtTrace(backend, name, values.slowest ? "slowest" : "failed", minutes));
    else if (what === "query" && name) console.log(lookAtSamples(await backend.query(name)));
    else throw new Error(`Look at what?\n\n${HELP}`);
    return 0;
  }
  if (command === "draft" && what) {
    // The name becomes a file name, so it can't be allowed to point somewhere else.
    if (!/^[A-Za-z0-9][\w.-]*$/.test(what)) throw new Error(`"${what}" can't be a file name`);
    const path = join(folder, "services", `${what}.md`);
    if (existsSync(path)) throw new Error(`${path} already exists, and this would overwrite it`);
    writeFileSync(path, await draftService(context, backend, what, new Date().toISOString().slice(0, 10)));
    console.log(`Wrote ${path}. Fill in each TODO: the check fails until somebody owns it.`);
    return 0;
  }
  throw new Error(`Unknown command\n\n${HELP}`);
}

main().then(
  (code) => (process.exitCode = code),
  (error: Error) => {
    console.error(error.message);
    process.exitCode = 2;
  },
);
