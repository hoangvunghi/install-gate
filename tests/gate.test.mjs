import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { ACTION, checkCommand } from "../js/gate.mjs";
import * as own from "../site-actions.js";
import * as shared from "../bridge/bridge-actions.js";

const NOW = Date.parse("2026-12-24"), ago = (d) => new Date(NOW - d * 864e5).toISOString();
const npm = (v) => ({ "dist-tags": { latest: Object.keys(v).at(-1) }, time: Object.fromEntries(Object.entries(v).map(([k, d]) => [k, ago(d)])), versions: Object.fromEntries(Object.keys(v).map((k) => [k, {}])) });
const web = (map) => async (u) => { const k = Object.keys(map).find((x) => u.includes(x)); return k ? { ok: true, status: 200, json: async () => map[k] } : { ok: false, status: 404 }; };

test("a made-up name stops the whole command, in English", async () => {
  const r = await checkCommand("npm i react zz-nope", { fetch: web({ "/react": npm({ "19.0.0": 90 }) }), now: NOW });
  assert.equal(r.decision, "stop");
  assert.deepEqual(r.packages.map((p) => p.verdict), ["ok", "stop"]);
  assert.match(r.packages[1].reason, /does not exist on npm/);
});
test("a fresh release names the version to use instead", async () => {
  const r = await checkCommand("npm i react", { fetch: web({ "/react": npm({ "18.0.0": 300, "19.0.0": 1 }) }), now: NOW });
  assert.equal(r.packages[0].use, "react@18.0.0");
});
test("an unreachable malware database is reported, not hidden", async () => {
  const f = web({ "/react": npm({ "19.0.0": 90 }) });
  const r = await checkCommand("npm i react", { fetch: async (u) => { if (u.includes("osv")) throw new Error("down"); return f(u); }, now: NOW });
  assert.equal(r.packages[0].malwareChecked, false);
});
test("text without packages and huge lists are refused with a reason", async () => {
  assert.equal((await checkCommand("hello")).ok, false);
  assert.equal((await checkCommand("npm i " + Array.from({ length: 30 }, (_, i) => "p" + i).join(" "))).ok, false);
});
test("the page and other sites get the same read, and only the bridge is open to all", () => {
  const got = (m) => { const l = []; m.registerActions({ register: (a) => l.push(a) }); return l; };
  const [a] = got(own), [b] = got(shared);
  assert.equal(a.name, b.name); assert.equal(a.effect, "read"); assert.equal(b.effect, "read"); assert.deepEqual(b.callerOrigins, ["*"]);
  assert.deepEqual(JSON.parse(readFileSync(new URL("../agent-manifest.json", import.meta.url))).actions.agentTools, [ACTION.name]);
});
