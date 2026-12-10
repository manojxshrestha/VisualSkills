#!/usr/bin/env node
/**
 * Generate terminal screenshot for sample project.
 * Uses a simple HTML page rendered to PNG via Puppeteer if available,
 * otherwise creates a placeholder SVG.
 */

import { writeFile, mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const OUT_DIR = resolve(__dirname, "../../placeholder-assets/images");
const OUT_FILE = join(OUT_DIR, "terminal.png");

const terminalSVG = `
<svg width="1920" height="1080" xmlns="http://www.w3.org/2000/svg">
  <rect width="100%" height="100%" fill="#1e1e1e"/>
  <text x="50" y="50" font-family="monospace" font-size="16" fill="#cccccc">user@deploy:~$ deploy push</text>
  <text x="50" y="90" font-family="monospace" font-size="16" fill="#4ec9b0">▶ Preparing deployment...</text>
  <text x="50" y="130" font-family="monospace" font-size="16" fill="#4ec9b0">▶ Building Docker image...</text>
  <text x="50" y="170" font-family="monospace" font-size="16" fill="#4ec9b0">▶ Pushing to registry...</text>
  <text x="50" y="210" font-family="monospace" font-size="16" fill="#4ec9b0">▶ Deploying to cluster...</text>
  <text x="50" y="250" font-family="monospace" font-size="16" fill="#4ec9b0">▶ Running health checks...</text>
  <text x="50" y="290" font-family="monospace" font-size="16" fill="#ce9178">✓ Build successful (1m 42s)</text>
  <text x="50" y="330" font-family="monospace" font-size="16" fill="#ce9178">✓ Deployed to https://app.example.com</text>
  <text x="50" y="370" font-family="monospace" font-size="16" fill="#ce9178">✓ Health checks passing</text>
  <text x="50" y="410" font-family="monospace" font-size="16" fill="#ce9178">✓ Auto-scaled: 3 → 12 instances</text>
  <text x="50" y="470" font-family="monospace" font-size="16" fill="#9cdcfe">$ curl -s https://app.example.com/health</text>
  <text x="50" y="510" font-family="monospace" font-size="16" fill="#dcdcaa">{"status":"ok","version":"2.4.1","uptime":"99.99%"}</text>
  <text x="50" y="570" font-family="monospace" font-size="16" fill="#6a9955"># Deploy complete in 1m 42s • Zero failures</text>
</svg>
`.trim();

async function main() {
  await mkdir(OUT_DIR, { recursive: true });

  // Try Puppeteer first, fall back to SVG
  try {
    const puppeteer = await import("puppeteer").catch(() => null);
    if (puppeteer) {
      const browser = await puppeteer.default.launch({ headless: true, args: ["--no-sandbox"] });
      const page = await browser.newPage();
      await page.setViewport({ width: 1920, height: 1080 });
      await page.setContent(`
        <html><body style="margin:0;background:#1e1e1e;color:#ccc;font-family:monospace;font-size:16px;padding:50px;white-space:pre;">
user@deploy:~$ deploy push
✓ Preparing deployment...
✓ Building Docker image...
✓ Pushing to registry...
✓ Deploying to cluster...
✓ Running health checks...
<span style="color:#ce9178">✓ Build successful (1m 42s)</span>
<span style="color:#ce9178">✓ Deployed to https://app.example.com</span>
<span style="color:#ce9178">✓ Health checks passing</span>
<span style="color:#ce9178">✓ Auto-scaled: 3 → 12 instances</span>
<span style="color:#9cdcfe">$ curl -s https://app.example.com/health</span>
<span style="color:#dcdcaa">{"status":"ok","version":"2.4.1","uptime":"99.99%"}</span>
<span style="color:#6a9955"># Deploy complete in 1m 42s • Zero failures</span>
        </body></html>
      `);
      await page.screenshot({ path: OUT_FILE, type: "png" });
      await browser.close();
      console.log(`Generated ${OUT_FILE} via Puppeteer`);
      return;
    }
  } catch (e) {
    console.log("Puppeteer not available, using SVG fallback");
  }

  // Fallback: write SVG and note it needs conversion
  const svgPath = OUT_FILE.replace(".png", ".svg");
  await writeFile(svgPath, terminalSVG);
  console.log(`Generated ${svgPath} (convert to PNG for rendering)`);
}

main().catch(console.error);