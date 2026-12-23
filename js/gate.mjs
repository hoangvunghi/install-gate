// The one check behind the form, the page's agent action, WebMCP and the bridge for other sites.
import { DEFAULTS, findInstalls, checkPackage } from "./package-check.mjs";

export const MAX = 25;
const VERDICT = { deny: "stop", ask: "ask", ok: "ok" };

export const ACTION = {
  name: "check_packages",
  description: "Look up every npm and PyPI package in an install command in the live registries. Call it before saying anything about a package. Returns a decision (stop, ask or go) and, per package, the verdict, reason and a safer replacement when there is one. Installs nothing.",
  effect: "read",
  inputSchema: {
    type: "object", additionalProperties: false, required: ["command"],
    properties: { command: { type: "string", minLength: 3, maxLength: 4000, description: "The exact command, such as: npm i react zod@4 or: pip install requests" } },
  },
};

export async function checkCommand(command, opt = {}) {
  const found = findInstalls(String(command ?? ""));
  if (!found.length) return { ok: false, reason: "No npm or PyPI package found. Paste a command such as: npm i react, or: pip install requests" };
  if (found.length > MAX) return { ok: false, reason: `That is ${found.length} packages. Check up to ${MAX} at a time.` };
  const packages = (await Promise.all(found.map((p) => checkPackage(p, DEFAULTS, { ...opt, lang: "en" })))).map((r) => ({
    name: r.name, registry: r.eco === "npm" ? "npm" : "PyPI", ...(r.want ? { requested: r.want } : {}), verdict: VERDICT[r.level], reason: r.msg,
    ...(r.use || r.real ? { use: r.use || r.real } : {}), ...(r.malwareChecked === false ? { malwareChecked: false } : {}),
  }));
  const decision = packages.some((p) => p.verdict === "stop") ? "stop" : packages.some((p) => p.verdict === "ask") ? "ask" : "go";
  return { ok: true, decision, packages };
}
