#!/usr/bin/env node
/**
 * Generate architecture diagram for sample project using Mermaid.
 */

import { writeFile, mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const OUT_DIR = resolve(__dirname, "../../placeholder-assets/images");
const OUT_FILE = join(OUT_DIR, "architecture.svg");

const mermaidCode = `
graph TD
    Client[Client / Browser] -->|HTTPS| CDN[CDN / Edge]
    CDN -->|Static Assets| Storage[Object Storage]
    CDN -->|API Requests| LB[Load Balancer]
    LB --> API[API Gateway]
    API --> Auth[Auth Service]
    API --> Workers[Worker Pool]
    Workers --> Queue[(Message Queue)]
    Workers --> DB[(PostgreSQL)]
    Workers --> Cache[(Redis Cache)]
    Workers --> Storage
    Queue --> Async[Async Workers]
    Async --> DB
    Async --> External[External APIs]
    
    classDef client fill:#e3f2fd,stroke:#1565c0,color:#0d47a1;
    classDef edge fill:#fff3e0,stroke:#ef6c00,color:#e65100;
    classDef compute fill:#f3e5f5,stroke:#7b1fa2,color:#4a148c;
    classDef data fill:#e8f5e9,stroke:#2e7d32,color:#1b5e20;
    classDef external fill:#fce4ec,stroke:#c2185b,color:#880e4f;
    
    class Client client;
    class CDN,LB,API,Auth edge;
    class Workers,Async compute;
    class Queue,DB,Cache,Storage data;
    class External external;
`.trim();

const architectureSVG = `
<svg width="1920" height="1080" xmlns="http://www.w3.org/2000/svg">
  <rect width="100%" height="100%" fill="#ffffff"/>
  <g font-family="system-ui" font-size="14" fill="#1a1a2e">
    <!-- Title -->
    <text x="960" y="40" text-anchor="middle" font-size="24" font-weight="600" fill="#1a1a2e">deploy.io Architecture</text>
    <text x="960" y="70" text-anchor="middle" font-size="14" fill="#666">High-level data flow — animated in video</text>
    
    <!-- Client -->
    <rect x="50" y="120" width="200" height="80" rx="8" fill="#e3f2fd" stroke="#1565c0" stroke-width="2"/>
    <text x="150" y="165" text-anchor="middle" font-size="16" font-weight="600" fill="#0d47a1">Client</text>
    <text x="150" y="185" text-anchor="middle" font-size="12" fill="#1565c0">Browser / CLI</text>
    
    <!-- CDN -->
    <rect x="50" y="250" width="200" height="80" rx="8" fill="#fff3e0" stroke="#ef6c00" stroke-width="2"/>
    <text x="150" y="295" text-anchor="middle" font-size="16" font-weight="600" fill="#e65100">CDN / Edge</text>
    <text x="150" y="315" text-anchor="middle" font-size="12" fill="#ef6c00">CloudFront / Cloudflare</text>
    
    <!-- Storage -->
    <rect x="50" y="380" width="200" height="80" rx="8" fill="#e8f5e9" stroke="#2e7d32" stroke-width="2"/>
    <text x="150" y="425" text-anchor="middle" font-size="16" font-weight="600" fill="#1b5e20">Object Storage</text>
    <text x="150" y="445" text-anchor="middle" font-size="12" fill="#2e7d32">Static Assets</text>
    
    <!-- Load Balancer -->
    <rect x="400" y="250" width="200" height="80" rx="8" fill="#fff3e0" stroke="#ef6c00" stroke-width="2"/>
    <text x="500" y="295" text-anchor="middle" font-size="16" font-weight="600" fill="#e65100">Load Balancer</text>
    <text x="500" y="315" text-anchor="middle" font-size="12" fill="#ef6c00">ALB / NGINX</text>
    
    <!-- API Gateway -->
    <rect x="700" y="250" width="200" height="80" rx="8" fill="#fff3e0" stroke="#ef6c00" stroke-width="2"/>
    <text x="800" y="295" text-anchor="middle" font-size="16" font-weight="600" fill="#e65100">API Gateway</text>
    <text x="800" y="315" text-anchor="middle" font-size="12" fill="#ef6c00">Rate limit / Route</text>
    
    <!-- Auth Service -->
    <rect x="1000" y="120" width="200" height="80" rx="8" fill="#fff3e0" stroke="#ef6c00" stroke-width="2"/>
    <text x="1100" y="165" text-anchor="middle" font-size="16" font-weight="600" fill="#e65100">Auth Service</text>
    <text x="1100" y="185" text-anchor="middle" font-size="12" fill="#ef6c00">JWT / OAuth</text>
    
    <!-- Worker Pool -->
    <rect x="1000" y="250" width="200" height="80" rx="8" fill="#f3e5f5" stroke="#7b1fa2" stroke-width="2"/>
    <text x="1100" y="295" text-anchor="middle" font-size="16" font-weight="600" fill="#4a148c">Worker Pool</text>
    <text x="1100" y="315" text-anchor="middle" font-size="12" fill="#7b1fa2">K8s Deployment</text>
    
    <!-- Message Queue -->
    <rect x="1000" y="380" width="200" height="80" rx="8" fill="#e8f5e9" stroke="#2e7d32" stroke-width="2"/>
    <text x="1100" y="425" text-anchor="middle" font-size="16" font-weight="600" fill="#1b5e20">Message Queue</text>
    <text x="1100" y="445" text-anchor="middle" font-size="12" fill="#2e7d32">Redis / RabbitMQ</text>
    
    <!-- PostgreSQL -->
    <rect x="1300" y="250" width="200" height="80" rx="8" fill="#e8f5e9" stroke="#2e7d32" stroke-width="2"/>
    <text x="1400" y="295" text-anchor="middle" font-size="16" font-weight="600" fill="#1b5e20">PostgreSQL</text>
    <text x="1400" y="315" text-anchor="middle" font-size="12" fill="#2e7d32">Primary DB</text>
    
    <!-- Redis Cache -->
    <rect x="1300" y="380" width="200" height="80" rx="8" fill="#e8f5e9" stroke="#2e7d32" stroke-width="2"/>
    <text x="1400" y="425" text-anchor="middle" font-size="16" font-weight="600" fill="#1b5e20">Redis Cache</text>
    <text x="1400" y="445" text-anchor="middle" font-size="12" fill="#2e7d32">Session / Cache</text>
    
    <!-- Async Workers -->
    <rect x="1300" y="510" width="200" height="80" rx="8" fill="#f3e5f5" stroke="#7b1fa2" stroke-width="2"/>
    <text x="1400" y="555" text-anchor="middle" font-size="16" font-weight="600" fill="#4a148c">Async Workers</text>
    <text x="1400" y="575" text-anchor="middle" font-size="12" fill="#7b1fa2">Background Jobs</text>
    
    <!-- External APIs -->
    <rect x="1000" y="510" width="200" height="80" rx="8" fill="#fce4ec" stroke="#c2185b" stroke-width="2"/>
    <text x="1100" y="555" text-anchor="middle" font-size="16" font-weight="600" fill="#880e4f">External APIs</text>
    <text x="1100" y="575" text-anchor="middle" font-size="12" fill="#c2185b">Stripe, GitHub, AWS</text>
    
    <!-- Arrows -->
    <g stroke="#333" stroke-width="2" fill="none" marker-end="url(#arrowhead)">
      <defs>
        <marker id="arrowhead" markerWidth="10" markerHeight="7" refX="9" refY="3.5" orient="auto">
          <polygon points="0 0, 10 3.5, 0 7" fill="#333"/>
        </marker>
      </defs>
      <!-- Client -> CDN -->
      <path d="M150 200 L150 250"/>
      <!-- CDN -> Storage -->
      <path d="M150 330 L150 380"/>
      <!-- CDN -> LB -->
      <path d="M250 290 L400 290"/>
      <!-- LB -> API -->
      <path d="M600 290 L700 290"/>
      <!-- API -> Auth -->
      <path d="M800 250 L1100 200"/>
      <!-- API -> Workers -->
      <path d="M900 290 L1000 290"/>
      <!-- Workers -> Queue -->
      <path d="M1100 330 L1100 380"/>
      <!-- Workers -> DB -->
      <path d="M1200 290 L1300 290"/>
      <!-- Workers -> Cache -->
      <path d="M1200 330 L1400 425"/>
      <!-- Workers -> Storage -->
      <path d="M1100 330 L1100 425"/>
      <!-- Queue -> Async -->
      <path d="M1200 420 L1400 510"/>
      <!-- Async -> DB -->
      <path d="M1400 510 L1400 330"/>
      <!-- Async -> External -->
      <path d="M1300 550 L1200 550"/>
    </g>
    
    <!-- Legend -->
    <g font-size="11" font-family="system-ui">
      <rect x="50" y="900" width="15" height="15" rx="3" fill="#e3f2fd" stroke="#1565c0"/>
      <text x="75" y="912" fill="#1a1a2e">Client</text>
      <rect x="180" y="900" width="15" height="15" rx="3" fill="#fff3e0" stroke="#ef6c00"/>
      <text x="205" y="912" fill="#1a1a2e">Edge / Gateway</text>
      <rect x="350" y="900" width="15" height="15" rx="3" fill="#f3e5f5" stroke="#7b1fa2"/>
      <text x="375" y="912" fill="#1a1a2e">Compute</text>
      <rect x="480" y="900" width="15" height="15" rx="3" fill="#e8f5e9" stroke="#2e7d32"/>
      <text x="505" y="912" fill="#1a1a2e">Data</text>
      <rect x="580" y="900" width="15" height="15" rx="3" fill="#fce4ec" stroke="#c2185b"/>
      <text x="605" y="912" fill="#1a1a2e">External</text>
    </g>
  </g>
</svg>
`.trim();

async function main() {
  await mkdir(OUT_DIR, { recursive: true });

  // Try @mermaid-js/mermaid-cli first
  try {
    const { execSync } = await import("node:child_process");
    execSync(`npx -y @mermaid-js/mermaid-cli -i - -o "${OUT_FILE}"`, {
      input: mermaidCode,
      stdio: ["pipe", "inherit", "inherit"]
    });
    console.log(`Generated ${OUT_FILE} via Mermaid CLI`);
    return;
  } catch (e) {
    console.log("Mermaid CLI not available, using SVG fallback");
  }

  // Fallback: write pre-rendered SVG
  await writeFile(OUT_FILE, architectureSVG);
  console.log(`Generated ${OUT_FILE} (fallback SVG)`);
}

main().catch(console.error);