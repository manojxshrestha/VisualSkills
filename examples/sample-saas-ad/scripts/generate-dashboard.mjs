#!/usr/bin/env node
/**
 * Generate dashboard screenshot for sample project.
 */

import { writeFile, mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const OUT_DIR = resolve(__dirname, "../../placeholder-assets/images");
const OUT_FILE = join(OUT_DIR, "dashboard.png");

const dashboardSVG = `
<svg width="1920" height="1080" xmlns="http://www.w3.org/2000/svg">
  <rect width="100%" height="100%" fill="#0d1117"/>
  <!-- Header -->
  <rect x="0" y="0" width="1920" height="60" fill="#161b22"/>
  <text x="30" y="40" font-family="system-ui" font-size="20" fill="#f0f6fc" font-weight="600">deploy.io</text>
  <text x="1700" y="40" font-family="system-ui" font-size="14" fill="#8b949e">Project: sample-app</text>

  <!-- Metrics row -->
  <rect x="30" y="90" width="450" height="140" rx="8" fill="#161b22" stroke="#30363d"/>
  <text x="50" y="130" font-family="system-ui" font-size="14" fill="#8b949e">BUILD TIME</text>
  <text x="50" y="190" font-family="system-ui" font-size="42" fill="#3fb950" font-weight="600">1m 42s</text>
  <text x="50" y="215" font-family="system-ui" font-size="12" fill="#8b949e">▼ 42% faster than avg</text>

  <rect x="510" y="90" width="450" height="140" rx="8" fill="#161b22" stroke="#30363d"/>
  <text x="530" y="130" font-family="system-ui" font-size="14" fill="#8b949e">SUCCESS RATE</text>
  <text x="530" y="190" font-family="system-ui" font-size="42" fill="#3fb950" font-weight="600">100%</text>
  <text x="530" y="215" font-family="system-ui" font-size="12" fill="#8b949e">247/247 tests passed</text>

  <rect x="990" y="90" width="450" height="140" rx="8" fill="#161b22" stroke="#30363d"/>
  <text x="1010" y="130" font-family="system-ui" font-size="14" fill="#8b949e">UPTIME (30d)</text>
  <text x="1010" y="190" font-family="system-ui" font-size="42" fill="#3fb950" font-weight="600">99.99%</text>
  <text x="1010" y="215" font-family="system-ui" font-size="12" fill="#8b949e">SLA: 99.95%</text>

  <rect x="1470" y="90" width="420" height="140" rx="8" fill="#161b22" stroke="#30363d"/>
  <text x="1490" y="130" font-family="system-ui" font-size="14" fill="#8b949e">ACTIVE INSTANCES</text>
  <text x="1490" y="190" font-family="system-ui" font-size="42" fill="#58a6ff" font-weight="600">12</text>
  <text x="1490" y="215" font-family="system-ui" font-size="12" fill="#8b949e">Auto-scaled from 3</text>

  <!-- Deploy history -->
  <rect x="30" y="260" width="930" height="750" rx="8" fill="#161b22" stroke="#30363d"/>
  <text x="50" y="300" font-family="system-ui" font-size="16" fill="#f0f6fc" font-weight="600">Recent Deployments</text>
  <text x="50" y="340" font-family="monospace" font-size="13" fill="#f0f6fc">#1247  ✓  main  2m ago  1m 42s  v2.4.1</text>
  <text x="50" y="375" font-family="monospace" font-size="13" fill="#f0f6fc">#1246  ✓  main  1h ago  1m 38s  v2.4.0</text>
  <text x="50" y="410" font-family="monospace" font-size="13" fill="#f0f6fc">#1245  ✓  feat/api  3h ago  1m 45s  v2.3.9</text>
  <text x="50" y="445" font-family="monospace" font-size="13" fill="#f0f6fc">#1244  ✓  main  6h ago  1m 41s  v2.3.8</text>
  <text x="50" y="480" font-family="monospace" font-size="13" fill="#8b949e">#1243  ✗  fix/auth  12h ago  —  rollback</text>
  <text x="50" y="515" font-family="monospace" font-size="13" fill="#f0f6fc">#1242  ✓  main  1d ago  1m 39s  v2.3.7</text>

  <!-- Instance scaling chart -->
  <rect x="990" y="260" width="900" height="750" rx="8" fill="#161b22" stroke="#30363d"/>
  <text x="1010" y="300" font-family="system-ui" font-size="16" fill="#f0f6fc" font-weight="600">Instance Scaling (24h)</text>
  <!-- Simple bar chart -->
  <g font-family="monospace" font-size="11" fill="#8b949e">
    <rect x="1030" y="380" width="60" height="400" fill="#30363d" rx="4"/>
    <rect x="1030" y="500" width="60" height="280" fill="#58a6ff" rx="4"/>
    <text x="1030" y="800" text-anchor="middle">00:00</text>
    <rect x="1120" y="320" width="60" height="460" fill="#30363d" rx="4"/>
    <rect x="1120" y="480" width="60" height="300" fill="#58a6ff" rx="4"/>
    <text x="1120" y="800" text-anchor="middle">03:00</text>
    <rect x="1210" y="280" width="60" height="500" fill="#30363d" rx="4"/>
    <rect x="1210" y="440" width="60" height="340" fill="#58a6ff" rx="4"/>
    <text x="1210" y="800" text-anchor="middle">06:00</text>
    <rect x="1300" y="220" width="60" height="560" fill="#30363d" rx="4"/>
    <rect x="1300" y="380" width="60" height="400" fill="#58a6ff" rx="4"/>
    <text x="1300" y="800" text-anchor="middle">09:00</text>
    <rect x="1390" y="180" width="60" height="600" fill="#30363d" rx="4"/>
    <rect x="1390" y="340" width="60" height="440" fill="#58a6ff" rx="4"/>
    <text x="1390" y="800" text-anchor="middle">12:00</text>
    <rect x="1480" y="160" width="60" height="620" fill="#30363d" rx="4"/>
    <rect x="1480" y="320" width="60" height="460" fill="#58a6ff" rx="4"/>
    <text x="1480" y="800" text-anchor="middle">15:00</text>
    <rect x="1570" y="200" width="60" height="580" fill="#30363d" rx="4"/>
    <rect x="1570" y="360" width="60" height="420" fill="#58a6ff" rx="4"/>
    <text x="1570" y="800" text-anchor="middle">18:00</text>
    <rect x="1660" y="260" width="60" height="520" fill="#30363d" rx="4"/>
    <rect x="1660" y="420" width="60" height="360" fill="#58a6ff" rx="4"/>
    <text x="1660" y="800" text-anchor="middle">21:00</text>
    <rect x="1750" y="300" width="60" height="480" fill="#30363d" rx="4"/>
    <rect x="1750" y="460" width="60" height="320" fill="#58a6ff" rx="4"/>
    <text x="1750" y="800" text-anchor="middle">24:00</text>
  </g>
  <text x="1010" y="830" font-family="system-ui" font-size="11" fill="#8b949e">■ Idle  ■ Active (auto-scaled)</text>
</svg>
`.trim();

async function main() {
  await mkdir(OUT_DIR, { recursive: true });

  try {
    const puppeteer = await import("puppeteer").catch(() => null);
    if (puppeteer) {
      const browser = await puppeteer.default.launch({ headless: true, args: ["--no-sandbox"] });
      const page = await browser.newPage();
      await page.setViewport({ width: 1920, height: 1080 });
      await page.setContent(`<html><body style="margin:0">${dashboardSVG}</body></html>`);
      await page.screenshot({ path: OUT_FILE, type: "png" });
      await browser.close();
      console.log(`Generated ${OUT_FILE} via Puppeteer`);
      return;
    }
  } catch (e) {
    console.log("Puppeteer not available, using SVG fallback");
  }

  const svgPath = OUT_FILE.replace(".png", ".svg");
  await writeFile(svgPath, dashboardSVG);
  console.log(`Generated ${svgPath} (convert to PNG for rendering)`);
}

main().catch(console.error);