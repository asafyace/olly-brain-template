/**
 * Runs the whole story on the real demo: healthy, broken in two ways, then changed behind the context's back.
 * What it prints is what the README shows.
 */
import { spawnSync } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";

const NEW_PAGE = "context/services/coupons.md";
const CHECKOUT = "context/services/checkout.md";
const written = readFileSync(CHECKOUT, "utf8");

function run(...args: string[]): { out: string; code: number } {
  const { stdout, stderr, status } = spawnSync("node", ["src/cli.ts", ...args], { encoding: "utf8" });
  return { out: stdout + stderr, code: status ?? -1 };
}

function print(...args: string[]): string {
  const { out, code } = run(...args);
  console.log(`\n$ ${args.join(" ")}\n${out.trimEnd()}\n[exit ${code}]`);
  return out;
}

async function until(what: string, done: () => boolean, seconds: number): Promise<void> {
  const start = Date.now();
  while (!done()) {
    if (Date.now() - start > seconds * 1000) {
      for (const args of [["check", "--live"], ["look", "alerts"], ["look", "signals"]]) print(...args);
      throw new Error(`Waited ${seconds} seconds for: ${what}`);
    }
    await new Promise((next) => setTimeout(next, 3000));
  }
  console.log(`(${what} after ${Math.round((Date.now() - start) / 1000)} seconds)`);
}

function start(fault: string): void {
  console.log(`\n=== ${fault || "healthy"} ===`);
  const { status, stderr } = spawnSync("docker", ["compose", "-f", "demo/compose.yaml", "up", "--detach", "--wait"], {
    encoding: "utf8",
    env: { ...process.env, FAULT: fault },
  });
  if (status !== 0) throw new Error(stderr);
}

function expect(what: string, text: string, pattern: RegExp): void {
  if (!pattern.test(text)) throw new Error(`Expected ${what}: ${pattern}`);
}

try {
  start("");
  await until("the context matches the system", () => run("check", "--live").out.includes("0 errors, 0 warnings"), 180);
  print("check", "--live");
  print("look", "signals");

  start("slow-bank");
  await until("CheckoutErrors fires", () => run("look", "alerts").out.includes("CheckoutErrors: firing"), 180);
  print("look", "alerts");
  const slow = print("look", "signals");
  expect("checkout to look guilty", slow, /^checkout +errors .*OUTSIDE NORMAL/m);
  expect("payment to have no errors", slow, /^payment +errors +0 %[^\n]*$/m);
  expect("payment to be slow", slow, /^payment +time .*OUTSIDE NORMAL/m);
  expect("the trace to show who gave up on whom", print("look", "trace", "checkout"), /gave up on payment after 1 second[\s\S]*ask the bank/);
  // The system is broken and the pages are still right, so this is no error.
  if (run("check", "--live").code !== 0) throw new Error(`A fault made the pages wrong:\n${print("check", "--live")}`);

  start("many-reads");
  await until("only SlowPages fires", () => {
    const { out } = run("look", "alerts");
    return out.includes("SlowPages: firing") && !out.includes("CheckoutErrors");
  }, 240);
  expect("stock to be slow", print("look", "signals"), /^stock +time .*OUTSIDE NORMAL/m);
  expect("the repeated read", print("look", "trace", "stock", "--slowest", "--minutes", "1"), /read one item x25/);

  start("new-service");
  await until("the check sees a service nobody wrote down", () => /"coupons" is running and has no page/.test(run("check", "--live").out), 120);
  await until("the check sees the call to it", () => /checkout -> coupons happens/.test(run("check", "--live").out), 60);
  print("check", "--live");
  print("draft", "coupons");
  console.log(`\n$ cat ${NEW_PAGE}\n${readFileSync(NEW_PAGE, "utf8")}`);
  expect("a draft nobody owns to be refused", print("check"), /no real owner/);
  writeFileSync(NEW_PAGE, readFileSync(NEW_PAGE, "utf8").replace("owner: TODO", "owner: shop team"));
  writeFileSync(CHECKOUT, written.replace("calls: [stock, payment]", "calls: [stock, payment, coupons]"));
  await until("the context matches again", () => run("check", "--live").out.includes("0 errors, 0 warnings"), 240);
  print("check", "--live");
  console.log("\nThe whole story works.");
} finally {
  writeFileSync(CHECKOUT, written);
  rmSync(NEW_PAGE, { force: true });
}
