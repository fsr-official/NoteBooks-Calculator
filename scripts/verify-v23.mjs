import { chromium } from "@playwright/test";
import assert from "node:assert/strict";

const browser = await chromium.launch({ channel: "chrome", headless: true });
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
const errors = [];
page.on("pageerror", (error) => errors.push(error.message));
page.on("console", (message) => {
  if (message.type() === "error") errors.push(message.text());
});
await page.goto("http://127.0.0.1:4173", { waitUntil: "networkidle" });
assert.equal(await page.locator("[data-calculator-mode]").count(), 6);
assert.equal(await page.locator(".expression-list").count(), 1);
assert.equal(await page.locator(".plot-canvas").count(), 1);
assert.equal(await page.locator(".plot-3d").count(), 1);

await page.locator('[data-calculator-mode="scientific"]').click();
await page.locator("#scientific-panel").waitFor({ state: "visible" });
await page.locator("#scientific-keypad button", { hasText: /^2$/ }).click();
await page.locator("#scientific-keypad button", { hasText: /^\+$/ }).click();
await page.locator("#scientific-keypad button", { hasText: /^2$/ }).click();
await page.keyboard.press("Enter");
await page.waitForFunction(() => document.querySelector("#scientific-display")?.textContent === "4");
assert.equal(await page.locator("#scientific-display").textContent(), "4");

await page.keyboard.press("Control+4");
await page.locator("#data-import").waitFor({ state: "visible" });
await page.keyboard.press("Control+5");
await page.locator("#dsl-editor").waitFor({ state: "visible" });
await page.keyboard.press("Control+6");
await page.locator(".figure-panel").waitFor({ state: "visible" });
await page.keyboard.press("Control+2");
assert.equal(await page.locator(".dimension-toggle").getAttribute("aria-pressed"), "true");
await page.keyboard.press("Control+1");
assert.equal(await page.locator(".dimension-toggle").getAttribute("aria-pressed"), "false");
await page.keyboard.press("Control+b");
assert.equal(await page.locator("#mode-sidebar").getAttribute("class"), "sidebar expanded");

await page.keyboard.press("Control+3");
await page.locator("#scientific-mode-btns [data-mode=history]").click();
assert.match(await page.locator("#scientific-history").textContent(), /2\+2/);
await page.screenshot({ path: "/tmp/calculator-v23-desktop.png", fullPage: true });
await page.setViewportSize({ width: 390, height: 844 });
await page.waitForFunction(() => matchMedia("(max-width: 760px)").matches);
await page.locator(".sidebar-toggle").click();
await page.locator("#mode-sidebar").waitFor({ state: "visible" });
assert.match(await page.locator("#mode-sidebar").getAttribute("class"), /open/);
await page.locator('[data-calculator-mode="graph-2d"]').click();
assert.doesNotMatch(await page.locator("#mode-sidebar").getAttribute("class"), /open/);
await page.screenshot({ path: "/tmp/calculator-v23-mobile.png", fullPage: true });
assert.deepEqual(errors, []);
console.log(JSON.stringify({ ok: true, modes: 6, scientific: "2+2=4", shortcuts: true, mobileDrawer: true, errors }));
await browser.close();
