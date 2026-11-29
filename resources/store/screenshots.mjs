// Store screenshots of the web app as the native apps show it, from a running server (see README.md).
// Usage: node screenshots.mjs [filter]   (filter: part of a name, e.g. "iphone" or "ipad-2")
import puppeteer from "puppeteer-core";
import { mkdirSync, readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const BASE = process.env.NOTES_URL ?? "http://127.0.0.1:8099";
const USER = process.env.NOTES_USER ?? "alex";
const PASSWORD = process.env.NOTES_PASSWORD ?? "demo-pass-123";
const CHROME = process.env.CHROME ?? "/usr/bin/google-chrome";
const OUT = join(HERE, "out");

/** CSS size, scale, and the status bar's height, drawn above the page as on the device. */
const DEVICES = {
  // 6.1" or 6.3" iPhone: 1206 x 2622.
  iphone: { w: 402, h: 874, dsf: 3, bar: 62, ipad: false },
  // 6.9" iPhone: 1320 x 2868.
  "iphone-6.9": { w: 440, h: 956, dsf: 3, bar: 62, ipad: false },
  // 13" iPad: 2064 x 2752.
  ipad: { w: 1032, h: 1376, dsf: 2, bar: 24, ipad: true },
};

const SHOTS = [
  ["iphone", "1-list", false, async () => {}],
  ["iphone", "2-note", false, async (p) => { await clickText(p, "Weekend in Lisbon"); await clickLabel(p, "View"); }],
  ["iphone", "3-editor", false, async (p) => { await clickText(p, "Q1 roadmap"); await clickLabel(p, "Formatting"); }],
  ["iphone", "4-tags", false, async (p) => { await clickLabel(p, "Tags"); }],
  ["iphone", "5-dark", true, async (p) => { await clickText(p, "Shakshuka (for 2)"); await clickLabel(p, "View"); }],
  ["ipad", "1-note", false, async (p) => { await clickText(p, "Weekend in Lisbon"); await clickLabel(p, "View"); }],
  ["ipad", "2-editor", false, async (p) => { await clickText(p, "Q1 roadmap"); await clickLabel(p, "Formatting"); }],
  ["ipad", "3-dark", true, async (p) => { await clickText(p, "Shakshuka (for 2)"); await clickLabel(p, "View"); }],
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** Logs the page in, as the demo user. */
async function login(page) {
  return page.evaluate(async (user, password) => {
    const build = (await (await fetch("/app/manifest.json")).json()).build;
    const headers = { "Content-Type": "application/json", "X-Notes-Build": build };
    const login = await (await fetch("/api/Login", { method: "POST", headers, body: JSON.stringify({ login: user, password }) })).json();
    if (!login.ok || !login.result?.ok) throw new Error("Login failed: " + JSON.stringify(login));
    return build;
  }, USER, PASSWORD);
}

/** Imports the sample notes: those already there are skipped. */
async function importSample(browser) {
  const page = await browser.newPage();
  await page.goto(BASE + "/");
  await login(page);
  const result = await page.evaluate(async (body) => {
    const build = (await (await fetch("/app/manifest.json")).json()).build;
    const check = await (await fetch("/import?name=sample-notes.json", { method: "POST", headers: { "X-Notes-Build": build }, body })).json();
    if (!check.ok) throw new Error("Import failed: " + JSON.stringify(check));
    const run = await (await fetch("/api/ImportRun", {
      method: "POST", headers: { "Content-Type": "application/json", "X-Notes-Build": build }, body: JSON.stringify({ token: check.result.token }),
    })).json();
    return run.result;
  }, readFileSync(join(HERE, "sample-notes.json"), "utf8"));
  console.log(`Sample notes: ${result.imported} imported, ${result.alreadyThere} already there`);
  await page.close();
}

/** The app as on an iOS device: its size, light or dark, and told it's in the native app. */
async function openApp(browser, device, dark) {
  const d = DEVICES[device];
  const context = await browser.createBrowserContext();
  const page = await context.newPage();
  await page.setUserAgent(d.ipad
    ? "Mozilla/5.0 (iPad; CPU OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148"
    : "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148");
  await page.setViewport({ width: d.w, height: d.h - d.bar, deviceScaleFactor: d.dsf, isMobile: true, hasTouch: true });
  await page.emulateMediaFeatures([{ name: "prefers-color-scheme", value: dark ? "dark" : "light" }]);
  await page.evaluateOnNewDocument(() => {
    window.NullbirdNative = { platform: "ios", serverUrl: "https://notes.example.com" };
  });
  await page.goto(BASE + "/");
  await login(page);
  await page.goto(BASE + "/", { waitUntil: "networkidle2" }).catch(() => {});
  await sleep(2500);
  return { context, page };
}

async function clickText(page, text) {
  const found = await page.evaluate((t) => {
    const el = [...document.querySelectorAll("body *")].find((e) => e.children.length === 0 && e.textContent.trim() === t && e.offsetParent);
    el?.click();
    return !!el;
  }, text);
  if (!found) throw new Error("No visible element with text: " + text);
  await sleep(900);
}

/** A button by the start of its aria-label or title. */
async function clickLabel(page, label) {
  const found = await page.evaluate((t) => {
    const el = [...document.querySelectorAll("button,[role=button]")]
      .find((b) => (b.getAttribute("aria-label") || b.title || "").startsWith(t) && b.offsetParent);
    el?.click();
    return !!el;
  }, label);
  if (!found) throw new Error("No visible button labelled: " + label);
  await sleep(900);
}

function statusIcons(c) {
  return `
<svg width="19" height="12" viewBox="0 0 19 12"><rect x="0" y="8" width="3" height="4" rx="1" fill="${c}"/><rect x="5" y="5.5" width="3" height="6.5" rx="1" fill="${c}"/><rect x="10" y="3" width="3" height="9" rx="1" fill="${c}"/><rect x="15" y="0" width="3" height="12" rx="1" fill="${c}"/></svg>
<svg width="17" height="12" viewBox="0 0 17 12"><path d="M8.5 2.5c2.4 0 4.6.9 6.3 2.5l1.2-1.2C14 1.8 11.4.8 8.5.8S3 1.8 1 3.8L2.2 5C3.9 3.4 6.1 2.5 8.5 2.5zm0 3.4c1.5 0 2.8.6 3.9 1.5l1.2-1.2C12.2 4.9 10.4 4.2 8.5 4.2S4.8 4.9 3.4 6.2l1.2 1.2c1.1-.9 2.4-1.5 3.9-1.5zm0 3.3c.6 0 1.2.2 1.6.6L8.5 11.4 6.9 9.8c.4-.4 1-.6 1.6-.6z" fill="${c}"/></svg>
<svg width="27" height="13" viewBox="0 0 27 13"><rect x=".5" y=".5" width="23" height="12" rx="3.5" fill="none" stroke="${c}" stroke-opacity=".4"/><rect x="2" y="2" width="20" height="9" rx="2" fill="${c}"/><path d="M25 4.5v4c.8-.3 1.4-1.1 1.4-2s-.6-1.7-1.4-2z" fill="${c}" fill-opacity=".45"/></svg>`;
}

/** The page under an iOS status bar, in the colour of the page's top bar. */
async function save(browser, device, page, file, dark) {
  const d = DEVICES[device];
  const background = await page.evaluate(() => {
    for (let e = document.elementFromPoint(window.innerWidth - 2, 2); e; e = e.parentElement) {
      const c = getComputedStyle(e).backgroundColor;
      if (c && c !== "rgba(0, 0, 0, 0)" && c !== "transparent") return c;
    }
    return getComputedStyle(document.body).backgroundColor;
  });
  const shot = await page.screenshot({ encoding: "base64" });
  const fg = dark ? "#fff" : "#000";
  const bar = d.ipad
    ? `<div style="height:${d.bar}px;display:flex;align-items:center;justify-content:space-between;padding:0 20px;box-sizing:border-box;font:600 13px -apple-system,'Helvetica Neue',Arial,sans-serif;color:${fg}">
         <span>9:41<span style="font-weight:500;margin-left:8px">Sat Nov 28</span></span><span style="display:flex;gap:6px;align-items:center">${statusIcons(fg)}</span></div>`
    : `<div style="height:${d.bar}px;display:flex;align-items:flex-end;justify-content:space-between;padding:0 34px 14px;box-sizing:border-box;font:600 17px -apple-system,'Helvetica Neue',Arial,sans-serif;color:${fg}">
         <span style="padding-left:18px">9:41</span><span style="display:flex;gap:6px;align-items:center">${statusIcons(fg)}</span></div>`;
  const composed = await browser.newPage();
  await composed.setViewport({ width: d.w, height: d.h, deviceScaleFactor: d.dsf });
  await composed.setContent(`<html><body style="margin:0;background:${background}">${bar}
    <img src="data:image/png;base64,${shot}" style="display:block;width:${d.w}px;height:${d.h - d.bar}px"></body></html>`);
  await composed.screenshot({ path: join(OUT, file) });
  await composed.close();
  console.log("Saved", file, `(${d.w * d.dsf} x ${d.h * d.dsf})`);
}

const filter = process.argv[2];
mkdirSync(OUT, { recursive: true });
const browser = await puppeteer.launch({ executablePath: CHROME, headless: true });
try {
  await importSample(browser);
  // The iPhone shots, also at 6.9" for when the store asks for that size.
  const shots = SHOTS.flatMap((s) => s[0] === "iphone" ? [s, ["iphone-6.9", ...s.slice(1)]] : [s]);
  for (const [device, name, dark, act] of shots) {
    const file = `${device}-${name}.png`;
    if (filter && !file.includes(filter)) continue;
    const { context, page } = await openApp(browser, device, dark);
    try {
      await act(page);
      await sleep(800);
      await save(browser, device, page, file, dark);
    } catch (e) {
      console.log("FAILED", file + ":", e.message);
    }
    await context.close();
  }
} finally {
  await browser.close();
}
