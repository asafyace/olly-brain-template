/**
 * Tests the real demo, one part at a time: healthy, slow-bank, many-reads or new-service.
 * Without a name it runs them all. What it prints is what the README shows.
 */
import { spawnSync } from "node:child_process";
import { readFileSync, rmSync, writeFileSync } from "node:fs";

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
  const { status, stderr } = spawnSync("docker", ["compose", "-f", "demo/compose.yaml", "up", "--build", "--detach", "--wait"], {
    encoding: "utf8",
    env: { ...process.env, FAULT: fault },
  });
  if (status !== 0) throw new Error(stderr);
}

function expect(what: string, text: string, pattern: RegExp): void {
  if (!pattern.test(text)) throw new Error(`Expected ${what}: ${pattern}`);
}

const parts: Record<string, () => Promise<void>> = {
  async healthy() {
    start("");
    await until("the context matches the system", () => run("check", "--live").out.includes("0 errors, 0 warnings"), 180);
    print("check", "--live");
    print("look", "alerts");
    print("look", "signals");
  },

  async "slow-bank"() {
    start("slow-bank");
    await until("CheckoutErrors fires", () => run("look", "alerts").out.includes("CheckoutErrors: firing"), 180);
    print("look", "alerts");
    const signals = print("look", "signals");
    expect("checkout to look guilty", signals, /^checkout +errors .*OUTSIDE NORMAL/m);
    expect("payment to have no errors", signals, /^payment +errors +0 %[^\n]*$/m);
    expect("payment to be slow", signals, /^payment +time .*OUTSIDE NORMAL/m);
    expect("the trace to show who gave up on whom", print("look", "trace", "checkout"), /gave up on payment after 1 second[\s\S]*ask the bank/);
    // The system is broken and the pages are still right, so this is no error.
    await until("a fault is no error in the pages", () => run("check", "--live").code === 0, 60);
  },

  async "many-reads"() {
    start("many-reads");
    await until("SlowPages fires", () => run("look", "alerts").out.includes("SlowPages: firing"), 180);
    expect("only SlowPages to fire", print("look", "alerts"), /^(?![\s\S]*CheckoutErrors: firing)/);
    expect("stock to be slow", print("look", "signals"), /^stock +time .*OUTSIDE NORMAL/m);
    expect("the repeated read", print("look", "trace", "stock", "--slowest"), /read one item x25/);
  },

  async "new-service"() {
    const page = "context/services/coupons.md";
    const checkout = "context/services/checkout.md";
    const written = readFileSync(checkout, "utf8");
    try {
      start("new-service");
      await until("the check sees a service and a call nobody wrote down", () => {
        const { out } = run("check", "--live");
        return /"coupons" is running and has no page/.test(out) && /checkout -> coupons happens/.test(out) && out.includes("2 errors, 0 warnings");
      }, 180);
      print("check", "--live");
      print("draft", "coupons");
      console.log(`\n$ cat ${page}\n${readFileSync(page, "utf8")}`);
      expect("a draft nobody owns to be refused", print("check"), /no real owner/);
      const filledIn = readFileSync(page, "utf8")
        .replace("owner: TODO", "owner: shop team")
        .replace("tier: TODO", "tier: high")
        .replace(/TODO: what[^\n]*/, "Works out the discount. When it breaks, checkout fails with it.")
        .replace(/TODO: the thing[^\n]*/, "It was added in a hurry and nobody has seen it fail yet.");
      writeFileSync(page, filledIn);
      writeFileSync(checkout, written.replace("calls: [stock, payment]", "calls: [stock, payment, coupons]"));
      await until("the context matches again", () => run("check", "--live").out.includes("0 errors, 0 warnings"), 90);
      print("check", "--live");
    } finally {
      writeFileSync(checkout, written);
      rmSync(page, { force: true });
    }
  },
};

const wanted = process.argv[2];
if (wanted && !parts[wanted]) throw new Error(`Unknown part: ${wanted}. There is: ${Object.keys(parts).join(", ")}`);
for (const [name, part] of Object.entries(parts)) if (!wanted || wanted === name) await part();
console.log("\nAll of it works.");
