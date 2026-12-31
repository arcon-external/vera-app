#!/usr/bin/env node

import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const EXCLUDED_PAGES = new Set([
]);

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function parseArgs(argv) {
  const opts = { dir: process.env.UI_SNAPSHOT_DIR ?? "/tmp/opencode/snap-cursor-audit", portal: true, pages: [], chrome: process.env.CHROME_BIN };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--dir") opts.dir = argv[++i];
    else if (a === "--chrome") opts.chrome = argv[++i];
    else if (a === "--no-portal") opts.portal = false;
    else if (a === "--page") opts.pages.push(path.resolve(argv[++i]));
    else if (a === "--help" || a === "-h") {
      console.log("usage: node scripts/cursor-audit.mjs [--dir DIR] [--no-portal] [--chrome BIN] [--page FILE]...");
      process.exit(0);
    } else {
      console.error(`unknown argument ${a}`);
      process.exit(2);
    }
  }
  opts.chrome ??= path.join(os.homedir(), "dev/vera-agent/bin/google-chrome");
  return opts;
}

function auditInPage() {
  const INTERACTIVE_ROLES = ["button", "link", "tab", "menuitem", "menuitemradio", "menuitemcheckbox", "option", "switch", "checkbox", "radio", "combobox", "treeitem"];
  const TEXT_INPUT = 'input:not([type]), input[type="text"], input[type="number"], input[type="search"], input[type="email"], input[type="password"], input[type="tel"], input[type="url"], input[type="date"], input[type="month"], input[type="datetime-local"], textarea, [contenteditable=""], [contenteditable="true"]';
  const PICKER_INPUT = 'input[type="checkbox"], input[type="radio"], input[type="file"], input[type="color"], input[type="button"], input[type="submit"], input[type="reset"], input[type="range"]';
  const ACTION = ["button", "a[href]", "summary", "select", PICKER_INPUT, ...INTERACTIVE_ROLES.map((r) => `[role="${r}"]`)].join(", ");
  const checked = {};
  const violations = [];
  const seen = new Set();

  const pathOf = (el) => {
    const parts = [];
    for (let n = el; n && n.nodeType === 1 && parts.length < 5; n = n.parentElement) {
      let s = n.tagName.toLowerCase();
      if (n.id) s += `#${n.id}`;
      else if (n.getAttribute("aria-label")) s += `[aria-label="${n.getAttribute("aria-label").slice(0, 30)}"]`;
      else if (n.getAttribute("data-testid")) s += `[data-testid="${n.getAttribute("data-testid")}"]`;
      else if (n.classList.length) s += "." + [...n.classList].slice(0, 2).join(".");
      parts.unshift(s);
    }
    return parts.join(" > ");
  };
  const isDisabled = (el) => el.matches(":disabled") || el.closest('[aria-disabled="true"]') !== null;

  const verify = (el, role, accept) => {
    const got = getComputedStyle(el).cursor;
    checked[role] = (checked[role] ?? 0) + 1;
    if (!accept.includes(got)) {
      violations.push({ role, expected: accept.join("|"), got, path: pathOf(el), text: (el.textContent ?? "").trim().slice(0, 40) });
    }
  };

  for (const el of document.querySelectorAll("body, body *")) {
    if (seen.has(el)) continue;
    const tag = el.tagName.toLowerCase();
    if (["script", "style", "template", "noscript", "head", "option", "optgroup"].includes(tag)) continue;
    if (el instanceof SVGElement && !(el.matches("svg") || el.closest("[data-chart-surface]"))) continue;
    if (el.getClientRects().length === 0) continue;

    if (el.closest("[data-chart-surface]") && !el.closest(ACTION + ", " + TEXT_INPUT)) {
      if (el.matches("[data-chart-surface], svg")) verify(el, "chart plot", ["crosshair"]);
      continue;
    }
    if (el.closest("[data-dragging]")) {
      verify(el, "dragging", ["grabbing"]);
      continue;
    }
    if (el.matches("[data-drag-handle]") && !isDisabled(el)) {
      verify(el, "drag handle", ["grab"]);
      continue;
    }
    if (el.matches('button[aria-busy="true"]:disabled')) {
      verify(el, "busy control", ["progress"]);
      continue;
    }
    if (el.matches(ACTION)) {
      verify(el, isDisabled(el) ? "disabled" : "action", [isDisabled(el) ? "not-allowed" : "pointer"]);
      continue;
    }
    if (el.matches(TEXT_INPUT)) {
      verify(el, isDisabled(el) ? "disabled" : "text entry", [isDisabled(el) ? "not-allowed" : "text"]);
      continue;
    }
    if (el.matches("label")) {
      const control = el.control ?? el.querySelector("input, select, textarea");
      if (control && control.matches(PICKER_INPUT + ", select")) {
        verify(el, control.disabled ? "disabled" : "action label", [control.disabled ? "not-allowed" : "pointer"]);
      } else {
        verify(el, "label", ["default"]);
      }
      continue;
    }
    if (el.matches("abbr[title], [data-cursor-help]")) {
      verify(el, "help", ["help"]);
      continue;
    }
    if (el.matches("[data-row-select], [data-row-open]")) {
      verify(el, el.matches("[data-row-select]") ? "selectable row" : "openable row", ["pointer"]);
      continue;
    }
    if (el.matches('[aria-busy="true"]')) {
      verify(el, "busy region", ["progress"]);
      continue;
    }
    if (el.closest(`${ACTION}, ${TEXT_INPUT}, label, [data-row-select], [data-row-open], [data-chart-surface], [aria-busy="true"], [aria-disabled="true"], abbr[title], [data-cursor-help]`)) continue;
    verify(el, "static", ["auto", "default"]);
  }
  return { checked, violations };
}

async function main() {
  const opts = parseArgs(process.argv.slice(2));

  if (!existsSync(opts.chrome)) {
    console.error(`cursor-audit: Chrome not found at ${opts.chrome} (use --chrome or CHROME_BIN)`);
    process.exit(2);
  }

  const files = [...opts.pages];
  if (files.length === 0) {
    const have = () => (existsSync(opts.dir) ? readdirSync(opts.dir).filter((f) => f.endsWith(".html")) : []);
    if (have().length === 0) {
      console.log(`cursor-audit: no harness pages in ${opts.dir}; running the harness`);
      const r = spawnSync("npx", ["vitest", "run", "--maxWorkers=2", "src/ui-snapshot.harness.test.tsx"], {
        cwd: path.join(repoRoot, "frontend"),
        env: { ...process.env, UI_SNAPSHOT: "1", UI_SNAPSHOT_DIR: opts.dir },
        stdio: "inherit",
      });
      if (r.status !== 0) {
        console.error("cursor-audit: the UI-snapshot harness failed");
        process.exit(2);
      }
    }
    for (const f of have().sort()) if (!EXCLUDED_PAGES.has(f)) files.push(path.join(opts.dir, f));
  }

  if (opts.portal && opts.pages.length === 0) {
    const out = path.join(os.tmpdir(), `vera-portal-${process.pid}.html`);
    const r = spawnSync("go", ["test", "./backend/api", "-run", "^TestWritePortalPageForCursorAudit$", "-count=1"], {
      cwd: repoRoot,
      env: { ...process.env, VERA_PORTAL_HTML_OUT: out },
      stdio: "inherit",
    });
    if (r.status !== 0 || !existsSync(out)) {
      console.error("cursor-audit: could not render the verify portal (use --no-portal to skip)");
      process.exit(2);
    }
    files.push(out);
  }

  if (files.length === 0) {
    console.error("cursor-audit: nothing to audit");
    process.exit(2);
  }

  const profile = mkdtempSync(path.join(os.tmpdir(), "cursor-audit-"));
  const chrome = spawn(opts.chrome, ["--headless=new", "--disable-gpu", "--no-sandbox", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: "ignore" });
  const cleanup = () => {
    chrome.kill("SIGKILL");
    rmSync(profile, { recursive: true, force: true });
  };
  process.on("exit", cleanup);

  try {
    let port = 0;
    for (let i = 0; i < 100 && !port; i++) {
      await new Promise((r) => setTimeout(r, 100));
      const f = path.join(profile, "DevToolsActivePort");
      if (existsSync(f)) port = Number(readFileSync(f, "utf8").split("\n")[0]);
    }
    if (!port) throw new Error("Chrome did not expose a DevTools port");

    const totals = {};
    const failures = [];
    let pages = 0;
    for (const file of files) {
      const target = await (await fetch(`http://127.0.0.1:${port}/json/new?about:blank`, { method: "PUT" })).json();
      const ws = new WebSocket(target.webSocketDebuggerUrl);
      await new Promise((res, rej) => {
        ws.onopen = res;
        ws.onerror = () => rej(new Error("DevTools socket failed"));
      });
      let id = 0;
      const pending = new Map();
      const loaded = new Promise((res) => {
        ws.onmessage = (m) => {
          const msg = JSON.parse(m.data);
          if (msg.method === "Page.loadEventFired") res();
          if (msg.id && pending.has(msg.id)) {
            pending.get(msg.id)(msg);
            pending.delete(msg.id);
          }
        };
      });
      const send = (method, params = {}) =>
        new Promise((res) => {
          const n = ++id;
          pending.set(n, res);
          ws.send(JSON.stringify({ id: n, method, params }));
        });
      await send("Page.enable");
      await send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 1400, deviceScaleFactor: 1, mobile: false });
      await send("Page.navigate", { url: pathToFileURL(file).href });
      await loaded;
      const r = await send("Runtime.evaluate", { expression: `(${auditInPage.toString()})()`, returnByValue: true });
      if (r.result?.exceptionDetails || !r.result?.result?.value) {
        failures.push({ file, role: "audit", expected: "ran", got: "script error", path: JSON.stringify(r.result?.exceptionDetails ?? r.error ?? r).slice(0, 200), text: "" });
      } else {
        const { checked, violations } = r.result.result.value;
        for (const [k, v] of Object.entries(checked)) totals[k] = (totals[k] ?? 0) + v;
        for (const v of violations) failures.push({ file, ...v });
      }
      pages++;
      ws.close();
      await fetch(`http://127.0.0.1:${port}/json/close/${target.id}`).catch(() => {});
    }

    console.log(`cursor-audit: ${pages} pages, elements checked by role:`);
    for (const [k, v] of Object.entries(totals).sort()) console.log(`  ${k.padEnd(16)} ${v}`);

    for (const role of ["action", "text entry", "disabled", "static"]) {
      if (!totals[role]) failures.push({ file: "(audit)", role, expected: "at least one element", got: "none", path: "", text: "" });
    }

    if (failures.length > 0) {
      const grouped = new Map();
      for (const f of failures) {
        const key = `${f.role}|${f.expected}|${f.got}|${f.path}`;
        const g = grouped.get(key) ?? { ...f, files: new Set(), count: 0 };
        g.files.add(path.basename(f.file));
        g.count++;
        grouped.set(key, g);
      }
      console.error(`\ncursor-audit: FAIL — ${failures.length} mismatches (${grouped.size} distinct)`);
      for (const g of grouped.values()) {
        const where = [...g.files].slice(0, 2).join(", ") + (g.files.size > 2 ? ` +${g.files.size - 2}` : "");
        console.error(`  [${g.role}] expected ${g.expected}, got ${g.got}: ${g.path} "${g.text}"  (${where}, x${g.count})`);
      }
      process.exitCode = 1;
    } else {
      console.log("cursor-audit: OK — every element matches the cursor map");
    }
  } finally {
    cleanup();
  }
}

main().catch((err) => {
  console.error(`cursor-audit: ${err.message}`);
  process.exit(2);
});
