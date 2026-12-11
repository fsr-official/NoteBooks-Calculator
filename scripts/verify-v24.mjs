import { chromium } from "@playwright/test";
import { readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

const LOCAL = "http://127.0.0.1:5173";
const CALC = "http://100.111.150.48:5174";
const errors = [];
const failures = [];
const check = (name, ok, detail = "") => {
  console.log(`${ok ? "PASS" : "FAIL"}  ${name}${ok ? "" : ` :: ${detail}`}`);
  if (!ok) failures.push(name);
};
const browser = await chromium.launch({ channel: "chrome", headless: true });
const context = await browser.newContext({ acceptDownloads: true });
context.on("page", (page) => {
  page.on("console", (m) => {
    const url = m.location()?.url ?? "";
    if (m.type() === "error" && !url.includes("favicon")) errors.push(`[console] ${m.text()} ${url}`);
  });
  page.on("pageerror", (e) => errors.push(`[pageerror] ${e.message}`));
});

// A: NoteBooks-Local renders the calculator and saves a Graph Spec.
const local = await context.newPage();
await local.goto(`${LOCAL}/?file=${encodeURIComponent("JEE-Science/AI-NOTES/PHYSICS/KINEMATICS.md")}`, { waitUntil: "domcontentloaded" });
await local.locator(".desmos-block").first().scrollIntoViewIfNeeded();
await local.waitForSelector(".desmos-block .native-graph canvas", { timeout: 45_000 });
const scrim = local.locator(".files-panel-scrim");
if (await scrim.count()) await scrim.click({ position: { x: 5, y: 5 } });
check("local renders calculator blocks", (await local.locator(".desmos-block .native-graph").count()) > 0);
check("block carries note path and theme", await local.locator(".desmos-block").first().evaluate((n) => Boolean(n.dataset.notePath && n.dataset.graphTheme)));
check("actions bar offers round-trip controls", (await local.locator(".native-graph-actions button").count()) >= 3);
const box = await local.locator(".desmos-block canvas").first().boundingBox();
check("graph canvas has a size", Boolean(box && box.width > 100 && box.height > 100));
const downloadPromise = local.waitForEvent("download", { timeout: 20_000 });
await local.locator('.native-graph-actions button[data-graph-action="save"]').first().click();
const noteSpec = JSON.parse(await readFile(await (await downloadPromise).path(), "utf8"));
check("saved spec is a valid Graph Spec", noteSpec.version === 1 && Boolean(noteSpec.figure));
check("saved spec keeps the note DSL", noteSpec.mode === "dsl" && noteSpec.dsl.source.includes("y=8x-x^2"), noteSpec.dsl?.source ?? "");
check("saved spec reports the night theme", noteSpec.figure.theme === "night", noteSpec.figure.theme);
const stored = await local.evaluate(() => Object.keys(window.localStorage).filter((k) => k.startsWith("notebooks-local:graph-spec:v1:")));
check("graph state is persisted per note", stored.length > 0, stored.join(","));

// B: the standalone calculator answers a parent page over postMessage.
const host = await context.newPage();
await host.setContent(`<iframe id="calc" src="${CALC}/" style="width:900px;height:600px"></iframe>`);
await host.evaluate(() => {
  window.messages = [];
  window.addEventListener("message", (e) => { if (e.data?.source === "notebooks-calculator") window.messages.push(e.data); });
});
const post = (id, type, payload = {}) => host.evaluate(([rid, rtype, rpayload]) => {
  document.getElementById("calc").contentWindow.postMessage({ source: "notebooks-calculator", version: 1, id: rid, type: rtype, payload: rpayload }, "*");
}, [id, type, payload]);
const call = async (id, type, payload = {}) => {
  for (let attempt = 0; attempt < 40; attempt += 1) {
    await post(id, type, payload);
    try {
      await host.waitForFunction((rid) => window.messages.some((m) => m.id === rid), id, { timeout: 800 });
      return await host.evaluate((rid) => window.messages.find((m) => m.id === rid), id);
    } catch { /* the calculator is still starting; retry */ }
  }
  throw new Error(`no response for ${id}`);
};
const first = await call("r1", "get-graph-spec");
check("host receives the graph spec", first.ok === true && first.result.version === 1);
check("calculator announces readiness on first contact", await host.evaluate(() => window.messages.some((m) => m.event === "ready")));
const applied = await call("r2", "apply-graph-spec", { spec: noteSpec });
check("standalone loads the spec saved in NoteBooks", applied.ok === true, JSON.stringify(applied).slice(0, 120));
const roundTrip = await call("r3", "get-graph-spec");
check("round trip preserves the DSL", roundTrip.result.dsl.source === noteSpec.dsl.source, roundTrip.result.dsl?.source ?? "");
check("host can drive the DSL", (await call("r4", "set-dsl", { source: "y = x^2" })).ok === true);
const edited = (await call("r5", "get-graph-spec")).result;
check("edited DSL is readable back", edited.dsl.source === "y = x^2", edited.dsl?.source);
check("graph changes are pushed to the host", await host.evaluate(() => window.messages.some((m) => m.event === "graph-changed")));
check("host can switch the figure theme", (await call("r6", "set-theme", { theme: "monochrome" })).ok === true);
check("theme change is reflected in the spec", (await call("r7", "get-graph-spec")).result.figure.theme === "monochrome");

// C: the edited spec is synced back into NoteBooks.
const editedPath = join(tmpdir(), "edited-graph-spec.json");
await writeFile(editedPath, JSON.stringify(edited, null, 2));
await local.locator('.native-graph-actions input[type="file"]').first().setInputFiles(editedPath);
await local.waitForFunction(() => document.querySelector(".native-graph-action-status")?.textContent?.includes("loaded"), null, { timeout: 20_000 });
const synced = await local.evaluate(() => {
  const key = Object.keys(window.localStorage).find((k) => k.startsWith("notebooks-local:graph-spec:v1:"));
  return key ? JSON.parse(window.localStorage.getItem(key)) : null;
});
check("edit syncs back into NoteBooks", synced?.dsl?.source === "y = x^2", synced?.dsl?.source ?? "none");
await browser.close();
console.log(errors.length ? `CONSOLE ERRORS:\n${errors.join("\n")}` : "CONSOLE  clean");
console.log(failures.length ? `FAILURES: ${failures.join(", ")}` : "ALL CHECKS PASSED");
process.exit(failures.length || errors.length ? 1 : 0);
