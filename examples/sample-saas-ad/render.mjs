#!/usr/bin/env node
/**
 * Render script for VisualSkills sample SaaS commercial.
 * Delegates to Remotion CLI for actual rendering.
 */

import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const PROJECT_ROOT = __dirname;

const COMPOSITIONS = [
  { id: "SaaSCommercial9x16", output: "out/9x16.mp4", width: 1080, height: 1920 },
  { id: "SaaSCommercial16x9", output: "out/16x9.mp4", width: 1920, height: 1080 }
];

function runCommand(command, args, options = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(command, args, {
      cwd: PROJECT_ROOT,
      stdio: "inherit",
      ...options
    });
    child.on("error", reject);
    child.on("close", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${command} exited with code ${code}`));
    });
  });
}

async function main() {
  console.log("🎬 VisualSkills Sample SaaS Commercial - Render Pipeline");
  console.log("=".repeat(60));

  // Check if dependencies are installed
  try {
    await runCommand("npx", ["remotion", "--version"]);
  } catch {
    console.error("❌ Remotion not installed. Run 'npm install' first.");
    process.exit(1);
  }

  // Create output directory
  await runCommand("mkdir", ["-p", "out"]);

  // Render both compositions
  for (const comp of COMPOSITIONS) {
    console.log(`\n📹 Rendering ${comp.id} (${comp.width}x${comp.height})...`);
    try {
      await runCommand("npx", [
        "remotion", "render",
        comp.id,
        comp.output,
        "--overwrite",
        `--width=${comp.width}`,
        `--height=${comp.height}`
      ]);
      console.log(`✅ ${comp.id} → ${comp.output}`);
    } catch (e) {
      console.error(`❌ Failed to render ${comp.id}: ${e.message}`);
      process.exit(1);
    }
  }

  console.log("\n🎉 All renders complete!");
  console.log("Output files:");
  for (const comp of COMPOSITIONS) {
    console.log(`  - ${comp.output}`);
  }
}

main().catch(e => {
  console.error("❌ Render failed:", e.message);
  process.exit(1);
});