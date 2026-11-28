#!/usr/bin/env node
/** Audit ADT content and fixed reader controls at responsive viewport sizes. */

import fs from "node:fs";
import http from "node:http";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);

function parseArgs(argv) {
  const args = {
    baseUrl: null,
    root: null,
    output: null,
    injectCss: null,
    limit: null,
    files: null,
    workers: 4,
    loadTimeout: 180000,
    viewports: "320x568,390x844,768x1024,1280x800",
  };
  for (let index = 0; index < argv.length; index += 1) {
    const token = argv[index];
    if (token === "--base-url") args.baseUrl = argv[++index];
    else if (token === "--root") args.root = argv[++index];
    else if (token === "--output") args.output = argv[++index];
    else if (token === "--inject-css") args.injectCss = argv[++index];
    else if (token === "--limit") args.limit = Number(argv[++index]);
    else if (token === "--files") args.files = argv[++index].split(",").map(value => value.trim()).filter(Boolean);
    else if (token === "--workers") args.workers = Number(argv[++index]);
    else if (token === "--load-timeout") args.loadTimeout = Number(argv[++index]);
    else if (token === "--viewports") args.viewports = argv[++index];
    else throw new Error(`Unknown argument: ${token}`);
  }
  if (!args.baseUrl && !args.root) throw new Error("--base-url or --root is required");
  if (args.baseUrl && args.root) throw new Error("Use either --base-url or --root, not both");
  if (!args.output) throw new Error("--output is required");
  if (!Number.isInteger(args.workers) || args.workers < 1 || args.workers > 12) throw new Error("--workers must be between 1 and 12");
  if (!Number.isFinite(args.loadTimeout) || args.loadTimeout < 1000) throw new Error("--load-timeout must be at least 1000ms");
  if (args.baseUrl) args.baseUrl = args.baseUrl.replace(/\/+$/, "");
  if (args.root) args.root = path.resolve(args.root);
  return args;
}

const mimeTypes = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".svg": "image/svg+xml",
  ".mp3": "audio/mpeg",
  ".mp4": "video/mp4",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

function staticServer(root) {
  return http.createServer((request, response) => {
    try {
      const requestPath = decodeURIComponent(new URL(request.url, "http://127.0.0.1").pathname);
      const target = path.resolve(root, `.${requestPath === "/" ? "/index.html" : requestPath}`);
      const relative = path.relative(root, target);
      if (relative.startsWith("..") || path.isAbsolute(relative)) return response.writeHead(403).end("Forbidden");
      if (!fs.statSync(target).isFile()) throw new Error("Not a file");
      response.writeHead(200, { "Content-Type": mimeTypes[path.extname(target).toLowerCase()] || "application/octet-stream" });
      fs.createReadStream(target).pipe(response);
    } catch {
      response.writeHead(404).end("Not found");
    }
  });
}

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => resolve(server.address().port));
  });
}

function close(server) {
  return new Promise(resolve => server.close(resolve));
}

function parseViewports(value) {
  return value.split(",").map(entry => {
    const match = /^(\d+)x(\d+)$/.exec(entry.trim());
    if (!match) throw new Error(`Invalid viewport: ${entry}`);
    return { name: entry.trim(), width: Number(match[1]), height: Number(match[2]) };
  });
}

function loadPlaywright() {
  const roots = [process.env.ADT_NODE_MODULES, process.env.NODE_PATH, path.dirname(fileURLToPath(import.meta.url))]
    .filter(Boolean);
  return require(require.resolve("playwright", { paths: roots }));
}

function browserExecutable() {
  return [
    process.env.BROWSER_EXECUTABLE,
    "C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe",
    "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe",
  ].filter(Boolean).find(candidate => fs.existsSync(candidate));
}

async function pageFiles(args) {
  if (args.files) return args.files;
  if (args.root) {
    const manifest = JSON.parse(fs.readFileSync(path.join(args.root, "content", "pages.json"), "utf8"));
    const files = [...new Set(manifest.map(entry => entry.href).filter(href => typeof href === "string" && href.endsWith(".html")))];
    return args.limit === null ? files : files.slice(0, args.limit);
  }
  const response = await fetch(`${args.baseUrl}/content/pages.json`);
  if (!response.ok) throw new Error(`Could not load pages.json: ${response.status}`);
  const manifest = await response.json();
  const files = [...new Set(manifest.map(entry => entry.href).filter(href => typeof href === "string" && href.endsWith(".html")))];
  return args.limit === null ? files : files.slice(0, args.limit);
}

async function inspect(page) {
  return page.evaluate(() => {
    const epsilon = 1.5;
    const visible = element => {
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      return style.display !== "none" && style.visibility !== "hidden" && Number(style.opacity || 1) > 0.01 && rect.width > 0 && rect.height > 0;
    };
    const rect = element => {
      if (!element) return null;
      const value = element.getBoundingClientRect();
      return {
        left: Math.round(value.left * 10) / 10,
        top: Math.round(value.top * 10) / 10,
        right: Math.round(value.right * 10) / 10,
        bottom: Math.round(value.bottom * 10) / 10,
        width: Math.round(value.width * 10) / 10,
        height: Math.round(value.height * 10) / 10,
      };
    };
    const isScrollableX = element => {
      let current = element.parentElement;
      while (current && current !== document.body) {
        const style = getComputedStyle(current);
        if (["auto", "scroll"].includes(style.overflowX) && current.scrollWidth > current.clientWidth + epsilon) return true;
        current = current.parentElement;
      }
      return false;
    };
    const readerDock = [...document.querySelectorAll("#nav-container > [role='group']")]
      .find(element => getComputedStyle(element).position === "fixed" && visible(element)) || null;
    const activityDock = [...document.querySelectorAll("#nav-container > div")]
      .find(element => element !== readerDock && getComputedStyle(element).position === "fixed" && visible(element)
        && element.querySelector("button") && !element.matches("canvas")) || null;
    const dockControls = readerDock ? [...readerDock.querySelectorAll("button, a, input, select, textarea")].filter(visible) : [];
    const offscreenControls = dockControls.filter(element => {
      const value = element.getBoundingClientRect();
      return (value.left < -epsilon || value.right > innerWidth + epsilon || value.top < -epsilon || value.bottom > innerHeight + epsilon)
        && !isScrollableX(element);
    }).map(element => ({
      label: element.getAttribute("aria-label") || element.getAttribute("title") || element.textContent?.trim() || element.tagName,
      rect: rect(element),
    }));
    const smallTargets = dockControls.filter(element => {
      const value = element.getBoundingClientRect();
      return value.width < 43 || value.height < 43;
    }).map(element => ({
      label: element.getAttribute("aria-label") || element.getAttribute("title") || element.textContent?.trim() || element.tagName,
      rect: rect(element),
    }));
    const contentOffscreen = [...document.querySelectorAll("#content img, #content table, #content input, #content textarea, #content select, #content button, #content [data-activity-item]")]
      .filter(visible)
      .filter(element => !element.closest(".sr-only") && !element.classList.contains("sr-only"))
      .filter(element => {
        const value = element.getBoundingClientRect();
        return (value.left < -epsilon || value.right > innerWidth + epsilon) && !isScrollableX(element);
      })
      .slice(0, 20)
      .map(element => ({ tag: element.tagName.toLowerCase(), id: element.id || element.dataset.id || "", rect: rect(element) }));
    const layoutOffscreen = [...document.querySelectorAll("#content, #content *")]
      .filter(visible)
      .filter(element => !element.closest(".sr-only") && !element.classList.contains("sr-only"))
      .filter(element => {
        const style = getComputedStyle(element);
        return !(style.pointerEvents === "none" && (style.position === "absolute" || style.position === "fixed"));
      })
      .filter(element => {
        const value = element.getBoundingClientRect();
        return !(value.width <= 1 && (value.right < -1000 || value.left > innerWidth + 1000));
      })
      .filter(element => {
        const value = element.getBoundingClientRect();
        return (value.left < -epsilon || value.right > innerWidth + epsilon) && !isScrollableX(element);
      })
      .sort((left, right) => right.getBoundingClientRect().width - left.getBoundingClientRect().width)
      .slice(0, 20)
      .map(element => ({
        tag: element.tagName.toLowerCase(),
        id: element.id || element.dataset.id || "",
        className: String(element.className || "").slice(0, 240),
        style: String(element.getAttribute("style") || "").slice(0, 240),
        rect: rect(element),
      }));
    const readerRect = rect(readerDock);
    const activityRect = rect(activityDock);
    const docksOverlap = Boolean(readerRect && activityRect
      && activityRect.bottom > readerRect.top - epsilon
      && activityRect.top < readerRect.bottom + epsilon);
    window.scrollTo(0, document.documentElement.scrollHeight);
    const meaningful = [...document.querySelectorAll("#content section :is(p, li, img, table, input, textarea, select, button, [data-activity-item])")]
      .filter(visible)
      .filter(element => !element.closest(".sr-only") && !element.classList.contains("sr-only"))
      .filter(element => element.matches("img, table, input, textarea, select, button, [data-activity-item]") || (element.textContent || "").trim().length > 0);
    const lastMeaningful = meaningful.at(-1) || null;
    const lastRect = rect(lastMeaningful);
    const bottomClear = !readerRect || !lastRect || lastRect.bottom <= readerRect.top - 8;
    return {
      viewport: { width: innerWidth, height: innerHeight },
      document: { width: document.documentElement.scrollWidth, height: document.documentElement.scrollHeight },
      horizontalOverflow: document.documentElement.scrollWidth > innerWidth + epsilon,
      readerDock: readerRect,
      activityDock: activityRect,
      dockControlCount: dockControls.length,
      offscreenControls,
      smallTargets,
      contentOffscreen,
      layoutOffscreen,
      docksOverlap,
      bottomClear,
      chromeStyles: {
        readerBottom: readerDock ? getComputedStyle(readerDock).bottom : null,
        activityBottom: activityDock ? getComputedStyle(activityDock).bottom : null,
        dockHeightVariable: getComputedStyle(document.documentElement).getPropertyValue("--adt-reader-dock-height").trim(),
        dockClearanceVariable: getComputedStyle(document.documentElement).getPropertyValue("--adt-reader-bottom-clearance").trim(),
      },
      lastMeaningful: lastMeaningful ? {
        tag: lastMeaningful.tagName.toLowerCase(),
        id: lastMeaningful.id || lastMeaningful.dataset.id || "",
        rect: lastRect,
      } : null,
    };
  });
}

function findings(file, viewport, result) {
  const output = [];
  const add = (code, message, detail = null) => output.push({ file, viewport: viewport.name, code, message, detail });
  if (result.horizontalOverflow) add("horizontal-overflow", `Document width ${result.document.width}px exceeds ${result.viewport.width}px.`);
  if (!result.readerDock) add("reader-dock-missing", "Reader control dock did not render.");
  if (result.readerDock && (result.readerDock.left < -1.5 || result.readerDock.right > result.viewport.width + 1.5)) {
    add("reader-dock-offscreen", "Reader control dock extends beyond the viewport.", result.readerDock);
  }
  if (result.readerDock && result.viewport.width < 768 && result.readerDock.height > 64) {
    add("reader-dock-multirow", "Mobile reader controls do not fit the reference single-row dock.", result.readerDock);
  } else if (result.readerDock && result.readerDock.height > Math.min(180, result.viewport.height * 0.45)) {
    add("reader-dock-too-tall", "Reader control dock consumes too much viewport height.", result.readerDock);
  }
  if (result.offscreenControls.length) add("dock-controls-offscreen", "Reader controls are inaccessible outside the viewport.", result.offscreenControls);
  if (result.smallTargets.length) add("dock-target-too-small", "Reader controls have touch targets smaller than 44px.", result.smallTargets);
  if (result.contentOffscreen.length) add("content-offscreen", "Interactive or meaningful content extends beyond the viewport.", result.contentOffscreen);
  if (result.layoutOffscreen.length) add("layout-offscreen", "Rendered content extends beyond the viewport without a scrollable container.", result.layoutOffscreen);
  if (result.docksOverlap) add("dock-overlap", "Activity controls overlap reader controls.", { reader: result.readerDock, activity: result.activityDock });
  if (!result.bottomClear) add("bottom-content-obscured", "The final meaningful content cannot scroll above the reader controls.", result.lastMeaningful);
  return output;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  let server = null;
  if (args.root) {
    server = staticServer(args.root);
    const port = await listen(server);
    args.baseUrl = `http://127.0.0.1:${port}`;
  }
  const viewports = parseViewports(args.viewports);
  const files = await pageFiles(args);
  const css = args.injectCss ? fs.readFileSync(path.resolve(args.injectCss), "utf8") : null;
  const { chromium } = loadPlaywright();
  const browser = await chromium.launch({ headless: true, executablePath: browserExecutable() });
  const context = await browser.newContext({ viewport: { width: 1280, height: 800 }, deviceScaleFactor: 1, serviceWorkers: "block" });
  const records = [];
  const allFindings = [];
  let nextIndex = 0;
  let completed = 0;
  try {
    const worker = async () => {
      const page = await context.newPage();
      const diagnostics = [];
      page.on("console", message => diagnostics.push(`console:${message.type()}: ${message.text()}`));
      page.on("pageerror", error => diagnostics.push(`pageerror: ${String(error)}`));
      try {
        while (true) {
          const index = nextIndex++;
          if (index >= files.length) return;
          const file = files[index];
          const url = `${args.baseUrl}/${file}?responsive-audit=${Date.now()}`;
          let loadError = null;
          diagnostics.length = 0;
          try {
            await page.goto(url, { waitUntil: "commit", timeout: 90000 });
            await page.locator("#nav-container > [role='group']").first().waitFor({ state: "visible", timeout: args.loadTimeout });
            await page.waitForFunction(() => {
              const content = document.querySelector("#content");
              return !document.querySelector("[data-testid='dock-skeleton']")
                && document.querySelectorAll("#nav-container button[data-dock-trigger]").length >= 3
                && content
                && getComputedStyle(content).opacity !== "0";
            }, null, { timeout: args.loadTimeout });
            await page.addStyleTag({ content: "*,*::before,*::after{transition:none!important;animation:none!important}" });
            if (css) await page.addStyleTag({ content: css });
          } catch (error) {
            loadError = String(error);
          }
          if (loadError) {
            for (const viewport of viewports) {
              allFindings.push({ file, viewport: viewport.name, code: "page-load-failed", message: loadError, detail: { diagnostics: diagnostics.slice(-30) } });
            }
          } else {
            for (const viewport of viewports) {
              await page.setViewportSize({ width: viewport.width, height: viewport.height });
              await page.evaluate(() => window.scrollTo(0, 0));
              await page.waitForTimeout(50);
              const result = await inspect(page);
              records.push({ file, viewport: viewport.name, ...result });
              allFindings.push(...findings(file, viewport, result));
            }
          }
          completed += 1;
          process.stdout.write(`\r${completed}/${files.length} ${file}                    `);
        }
      } finally {
        await page.close();
      }
    };
    await Promise.all(Array.from({ length: Math.min(args.workers, files.length) }, () => worker()));
  } finally {
    await browser.close();
    if (server) await close(server);
  }
  const report = {
    generatedAt: new Date().toISOString(),
    baseUrl: args.baseUrl,
    files: files.length,
    viewports,
    records,
    findings: allFindings,
    summary: allFindings.reduce((summary, finding) => {
      summary[finding.code] = (summary[finding.code] || 0) + 1;
      return summary;
    }, {}),
  };
  fs.mkdirSync(path.dirname(path.resolve(args.output)), { recursive: true });
  fs.writeFileSync(path.resolve(args.output), `${JSON.stringify(report, null, 2)}\n`);
  process.stdout.write("\n");
  console.log(JSON.stringify({ files: report.files, records: report.records.length, findings: report.findings.length, summary: report.summary }, null, 2));
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
