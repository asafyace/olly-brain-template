/**
 * A small shop: web -> checkout -> payment and stock. One file, and the first argument says which part this is.
 * FAULT breaks it in a way that the first look gets wrong:
 *   slow-bank    the bank takes 3 seconds, so checkout gives up and the errors show there, not in payment
 *   many-reads   stock reads its items one by one, so every page is slow and nothing fails
 *   new-service  checkout starts to call coupons, which nobody wrote down
 */
import { createServer } from "node:http";
import { context, propagation, SpanKind, SpanStatusCode } from "@opentelemetry/api";
import { inSpan, start } from "./telemetry.ts";

const role = process.argv[2] ?? "web";
const fault = process.env.FAULT ?? "";
const PORT = 8080;
const wait = (ms: number) => new Promise((done) => setTimeout(done, ms));
const about = (ms: number) => wait(ms * (0.8 + Math.random() * 0.4));

/** One service calls another. Checkout's limit of one second is the detail that decides who gets blamed. */
function call(service: string, path: string): Promise<void> {
  return inSpan(`call ${service}`, SpanKind.CLIENT, { "peer.service": service }, async () => {
    const headers: Record<string, string> = {};
    propagation.inject(context.active(), headers);
    let response: Response;
    try {
      response = await fetch(`http://${service}:${PORT}${path}`, { method: "POST", headers, signal: AbortSignal.timeout(role === "checkout" ? 1000 : 5000) });
    } catch (error) {
      throw new Error((error as Error).name === "TimeoutError" ? `gave up on ${service} after 1 second` : `could not reach ${service}`);
    }
    await response.arrayBuffer();
    if (!response.ok) throw new Error(`${service} answered ${response.status}`);
  });
}

const readFromDatabase = (name: string, ms: number) => inSpan(name, SpanKind.INTERNAL, {}, () => about(ms));

const roles: Record<string, () => Promise<void>> = {
  async web() {
    await about(10);
    await call("checkout", "/order");
  },
  async checkout() {
    await about(10);
    if (fault === "new-service") await call("coupons", "/apply");
    await call("stock", "/reserve");
    await call("payment", "/charge");
  },
  async payment() {
    // There is no real bank here, only a timer that behaves like one.
    await inSpan("ask the bank", SpanKind.CLIENT, { "peer.service": "bank" }, () => about(fault === "slow-bank" ? 3000 : 80));
  },
  async stock() {
    if (fault === "many-reads") for (let i = 0; i < 25; i++) await readFromDatabase("read one item", 25);
    else await readFromDatabase("read 25 items", 20);
  },
  async coupons() {
    await about(15);
  },
};

async function traffic(): Promise<never> {
  for (;;) {
    fetch("http://web:8080/buy", { method: "POST" }).then((r) => r.arrayBuffer()).catch(() => {});
    await about(250);
  }
}

function serve(work: () => Promise<void>): void {
  start(role);
  createServer((request, response) => {
    if (request.url === "/healthz") return void response.end("ok");
    const parent = propagation.extract(context.active(), request.headers);
    context.with(parent, () =>
      inSpan(`${request.method} ${request.url}`, SpanKind.SERVER, {}, async (span) => {
        try {
          await work();
          response.end("done\n");
        } catch (error) {
          span.setStatus({ code: SpanStatusCode.ERROR, message: (error as Error).message });
          response.writeHead(502).end("failed\n");
        }
      }),
    );
  }).listen(PORT);
}

// Without this, a container ignores the request to stop and Docker waits ten seconds.
process.on("SIGTERM", () => process.exit(0));
if (role === "traffic") await traffic();
else if (roles[role]) serve(roles[role]);
else throw new Error(`Unknown role: ${role}`);
