import { ACTION, checkCommand } from "./gate.mjs";

const $ = (id) => document.getElementById(id);
const el = (tag, text, cls) => { const n = document.createElement(tag); if (text) n.textContent = text; if (cls) n.className = cls; return n; };
const HEAD = { stop: "Stop. Do not run this.", ask: "Check these before you run it.", go: "No warning signs. Go ahead." };
const WORD = { stop: "Stop", ask: "Ask", ok: "OK" };
let run = 0;

async function show(command) {
  const mine = ++run;
  $("cmd").value = command;
  $("go").disabled = true;
  $("barrier").dataset.state = "busy";
  $("out").replaceChildren(el("p", "Looking the packages up…"));
  let r;
  try { r = await checkCommand(command); } catch (e) { r = { ok: false, reason: `The check failed (${e.message}). Try again.` }; }
  if (mine !== run) return r;
  $("go").disabled = false;
  if (!r.ok) { $("barrier").dataset.state = "idle"; $("out").replaceChildren(el("p", r.reason)); return r; }
  $("barrier").dataset.state = r.decision;
  const list = el("ul");
  for (const p of r.packages) {
    const li = el("li"); li.dataset.v = p.verdict;
    li.append(el("b", WORD[p.verdict]), el("code", p.requested ? `${p.name} ${p.requested}` : p.name), el("span", p.reason));
    list.append(li);
  }
  $("out").replaceChildren(el("h2", HEAD[r.decision]), list);
  if (r.packages.some((p) => p.malwareChecked === false)) $("out").append(el("p", "The OSV malware database could not be reached, so that check was skipped.", "note"));
  return r;
}

$("gate").addEventListener("submit", (e) => { e.preventDefault(); show($("cmd").value.trim()); });
$("cmd").addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); $("gate").requestSubmit(); } });
for (const b of document.querySelectorAll(".ex")) b.addEventListener("click", () => show(b.textContent));

const url = new URL("install_gate", document.baseURI).href;
$("neturl").textContent = url;
$("copy").addEventListener("click", async () => {
  try { await navigator.clipboard.writeText(url); $("copy").textContent = "Copied"; } catch { getSelection().selectAllChildren($("neturl")); }
  setTimeout(() => { $("copy").textContent = "Copy network URL"; }, 2000);
});

// WebMCP: browser agents can call the same check without the chat.
document.modelContext?.registerTool({ name: ACTION.name, description: ACTION.description, inputSchema: ACTION.inputSchema, annotations: { readOnlyHint: true, untrustedContentHint: true }, execute: ({ command }) => show(command) })?.catch?.((e) => console.warn("WebMCP:", e));
