#!/usr/bin/env node
/**
 * Generate code editor screenshot for sample project.
 */

import { writeFile, mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const OUT_DIR = resolve(__dirname, "../../placeholder-assets/images");
const OUT_FILE = join(OUT_DIR, "code-editor.png");

const codeEditorSVG = `
<svg width="1920" height="1080" xmlns="http://www.w3.org/2000/svg">
  <rect width="100%" height="100%" fill="#1e1e1e"/>
  <!-- Title bar -->
  <rect x="0" y="0" width="1920" height="40" fill="#333333"/>
  <text x="20" y="28" font-family="system-ui" font-size="13" fill="#cccccc">deploy.io.yml - sample-app - Visual Studio Code</text>

  <!-- Sidebar -->
  <rect x="0" y="40" width="280" height="1040" fill="#252526"/>
  <text x="20" y="70" font-family="system-ui" font-size="11" fill="#cccccc" font-weight="600">EXPLORER</text>
  <text x="20" y="100" font-family="monospace" font-size="12" fill="#cccccc">📁 sample-app</text>
  <text x="40" y="125" font-family="monospace" font-size="12" fill="#cccccc">📄 deploy.io.yml</text>
  <text x="40" y="150" font-family="monospace" font-size="12" fill="#9cdcfe">📄 package.json</text>
  <text x="40" y="175" font-family="monospace" font-size="12" fill="#9cdcfe">📄 src/</text>
  <text x="40" y="200" font-family="monospace" font-size="12" fill="#9cdcfe">📄 tests/</text>
  <text x="40" y="225" font-family="monospace" font-size="12" fill="#9cdcfe">📄 .github/</text>

  <!-- Editor area -->
  <rect x="280" y="40" width="1640" height="1040" fill="#1e1e1e"/>
  <!-- Line numbers -->
  <g font-family="monospace" font-size="13" fill="#858585" text-anchor="end">
    <text x="320" y="80">1</text>
    <text x="320" y="105">2</text>
    <text x="320" y="130">3</text>
    <text x="320" y="155">4</text>
    <text x="320" y="180">5</text>
    <text x="320" y="205">6</text>
    <text x="320" y="230">7</text>
    <text x="320" y="255">8</text>
    <text x="320" y="280">9</text>
    <text x="320" y="305">10</text>
    <text x="320" y="330">11</text>
    <text x="320" y="355">12</text>
    <text x="320" y="380">13</text>
    <text x="320" y="405">14</text>
    <text x="320" y="430">15</text>
    <text x="320" y="455">16</text>
    <text x="320" y="480">17</text>
    <text x="320" y="505">18</text>
  </g>
  <!-- Code content -->
  <g font-family="monospace" font-size="13" fill="#d4d4d4">
    <text x="340" y="80">version: "1.0"</text>
    <text x="340" y="105">name: sample-app</text>
    <text x="340" y="130">framework: nodejs</text>
    <text x="340" y="155">runtime: nodejs20</text>
    <text x="340" y="180">region: auto</text>
    <text x="340" y="205"></text>
    <text x="340" y="230">build:</text>
    <text x="360" y="255">command: npm ci &amp;&amp; npm run build</text>
    <text x="360" y="280">cache: true</text>
    <text x="340" y="305"></text>
    <text x="340" y="330">deploy:</text>
    <text x="360" y="355">strategy: rolling</text>
    <text x="360" y="380">healthCheck: /health</text>
    <text x="360" y="405">rollbackOnFailure: true</text>
    <text x="340" y="430"></text>
    <text x="340" y="455">autoscaling:</text>
    <text x="360" y="480">minInstances: 3</text>
    <text x="360" y="505">maxInstances: 50</text>
  </g>
  <!-- Syntax highlighting colors -->
  <g font-family="monospace" font-size="13">
    <text x="340" y="80" fill="#9cdcfe">version:</text>
    <text x="420" y="80" fill="#ce9178">"1.0"</text>
    <text x="340" y="105" fill="#9cdcfe">name:</text>
    <text x="400" y="105" fill="#ce9178">sample-app</text>
    <text x="340" y="130" fill="#9cdcfe">framework:</text>
    <text x="430" y="130" fill="#ce9178">nodejs</text>
    <text x="340" y="155" fill="#9cdcfe">runtime:</text>
    <text x="425" y="155" fill="#ce9178">nodejs20</text>
    <text x="340" y="180" fill="#9cdcfe">region:</text>
    <text x="410" y="180" fill="#ce9178">auto</text>
    <text x="340" y="230" fill="#dcdcaa">build:</text>
    <text x="360" y="255" fill="#9cdcfe">command:</text>
    <text x="440" y="255" fill="#ce9178">npm ci &amp;&amp; npm run build</text>
    <text x="360" y="280" fill="#9cdcfe">cache:</text>
    <text x="410" y="280" fill="#4ec9b0">true</text>
    <text x="340" y="330" fill="#dcdcaa">deploy:</text>
    <text x="360" y="355" fill="#9cdcfe">strategy:</text>
    <text x="430" y="355" fill="#ce9178">rolling</text>
    <text x="360" y="380" fill="#9cdcfe">healthCheck:</text>
    <text x="450" y="380" fill="#ce9178">/health</text>
    <text x="360" y="405" fill="#9cdcfe">rollbackOnFailure:</text>
    <text x="500" y="405" fill="#4ec9b0">true</text>
    <text x="340" y="455" fill="#dcdcaa">autoscaling:</text>
    <text x="360" y="480" fill="#9cdcfe">minInstances:</text>
    <text x="475" y="480" fill="#b5cea8">3</text>
    <text x="360" y="505" fill="#9cdcfe">maxInstances:</text>
    <text x="480" y="505" fill="#b5cea8">50</text>
  </g>
  <!-- Cursor -->
  <rect x="340" y="505" width="2" height="18" fill="#ffffff" opacity="0.5"/>
  <!-- Minimap indicator -->
  <rect x="1880" y="40" width="20" height="1040" fill="#1e1e1e"/>
  <rect x="1885" y="80" width="10" height="400" fill="#333333" rx="2"/>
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
      await page.setContent(`<html><body style="margin:0">${codeEditorSVG}</body></html>`);
      await page.screenshot({ path: OUT_FILE, type: "png" });
      await browser.close();
      console.log(`Generated ${OUT_FILE} via Puppeteer`);
      return;
    }
  } catch (e) {
    console.log("Puppeteer not available, using SVG fallback");
  }

  const svgPath = OUT_FILE.replace(".png", ".svg");
  await writeFile(svgPath, codeEditorSVG);
  console.log(`Generated ${svgPath} (convert to PNG for rendering)`);
}

main().catch(console.error);