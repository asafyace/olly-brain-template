import assert from "node:assert/strict";
import { test } from "node:test";
import type { Span } from "../src/backend.ts";
import { roomy } from "../src/draft.ts";
import { show } from "../src/live.ts";
import { tree } from "../src/look.ts";

const span = (id: string, parent: string | undefined, name: string, startMs: number, durationMs: number, error?: string): Span => ({
  id, parent, service: "shop", name, startMs, durationMs, error,
});

test("a trace is drawn in the order things happened", () => {
  const shown = tree([span("c", "a", "second", 20, 1500, "gave up"), span("b", "a", "first", 10, 5), span("a", undefined, "whole", 0, 1600)]);
  assert.equal(shown, "shop: whole 1.60 s\n  shop: first 5 ms\n  shop: second 1.50 s  FAILED: gave up");
});

test("many equal steps in a row become one line that says how many", () => {
  const reads = Array.from({ length: 25 }, (_, i) => span(`r${i}`, "a", "read one item", i * 10, 10));
  assert.equal(tree([span("a", undefined, "whole", 0, 260), ...reads]), "shop: whole 260 ms\n  shop: read one item x25, together 250 ms");
});

test("a trace that lost its first span is still drawn", () => {
  assert.equal(tree([span("b", "lost", "rest", 0, 5)]), "shop: rest 5 ms");
});

test("numbers are short enough to read", () => {
  assert.equal(show(0.12345, "s"), "0.123 s");
  assert.equal(show(3.14159), "3.1");
  assert.equal(show(1234.5), "1235");
  assert.equal(roomy(0.0173, 2), 0.03);
});
