import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { fixture, hashes } from "./fdm-guard-ui-fixture.mjs";
import {
  selection,
  lookup,
  asset,
} from "../public/previews/fdm-guard-01/contract.js";
test("32 distinct direct links resolve against the right generation and source", () => {
  const links = Array.from(
    readFileSync("src/content/docs/fdm-guard/index.mdx", "utf8").matchAll(
      /index.html(#[^"]+)/g,
    ),
    (m) => m[1],
  );
  assert.equal(links.length, 32);
  assert.deepEqual(links.sort(), [...hashes].sort());
  const routes = fixture();
  for (const hash of links) {
    const s = selection(hash),
      data = JSON.parse(routes[s.manifest].body);
    const row = lookup(data, s);
    assert.equal(row.parts.length === 0, s.reference);
    assert.ok(routes[asset(row.views.before.scene[0].glb, s.manifest)]);
    assert.throws(() => lookup({ ...data, physical_validation: true }, s));
    assert.throws(() => lookup({ ...data, cases: [] }, s));
    assert.throws(() => lookup({ ...data, cases: [row, row] }, s));
    assert.throws(() =>
      lookup({ ...data, cases: [{ ...row, sourceRevision: "unknown" }] }, s),
    );
  }
});
test("bad selections and external paths never fall back", () => {
  for (const h of [
    "#metal_tenbox-v2_30",
    "#printed_7u40-metal_50",
    "#metal_7u40-metal_35",
    "#x",
    "#metal_7u40-metal_30_",
  ])
    assert.throws(() => selection(h));
  for (const path of [
    null,
    "//example.com/a",
    "https://example.com",
    "../../../../../x",
  ])
    assert.throws(() => asset(path, selection("").manifest));
});
