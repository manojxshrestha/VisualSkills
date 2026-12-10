import type { Storyboard } from "./types";

export const storyboard: Storyboard = {
  "schemaVersion": "1.0",
  "videoType": "saas-commercial",
  "industry": "software-saas",
  "durationSeconds": 30,
  "aspectRatios": ["16:9", "9:16"],
  "scenes": [
    {
      "sceneId": "scene-hook",
      "purpose": "hook",
      "startPercent": 0,
      "endPercent": 10,
      "shots": [
        {
          "shotId": "shot-hook-terminal",
          "purpose": "code-or-terminal",
          "startPercent": 0,
          "endPercent": 100,
          "intentional": false,
          "visualDescription": "Terminal showing failed deploy command with error output",
          "audioCues": [
            { "type": "sfx", "role": "interface", "anchorTime": 1.0, "assetRef": "vsa-terminal-error" }
          ],
          "captions": [
            { "startOffset": 1.5, "endOffset": 2.5, "text": "Deploy failed: timeout", "intentional": false }
          ]
        }
      ]
    },
    {
      "sceneId": "scene-problem",
      "purpose": "problem",
      "startPercent": 10,
      "endPercent": 25,
      "shots": [
        {
          "shotId": "shot-problem-workflow",
          "purpose": "workflow-friction",
          "startPercent": 0,
          "endPercent": 60,
          "intentional": false,
          "visualDescription": "Split screen: manual config editing, multiple terminal tabs, dashboard clicks",
          "audioCues": [
            { "type": "sfx", "role": "rhythmic-accent", "anchorTime": 4.0, "assetRef": "vsa-click" },
            { "type": "sfx", "role": "rhythmic-accent", "anchorTime": 5.0, "assetRef": "vsa-click" },
            { "type": "sfx", "role": "rhythmic-accent", "anchorTime": 5.5, "assetRef": "vsa-click" }
          ],
          "captions": [
            { "startOffset": 3.5, "endOffset": 4.5, "text": "Edit config", "intentional": false },
            { "startOffset": 4.5, "endOffset": 5.5, "text": "Run deploy", "intentional": false },
            { "startOffset": 5.5, "endOffset": 5.7, "text": "Wait...", "intentional": false }
          ]
        },
        {
          "shotId": "shot-problem-cost",
          "purpose": "cost-indicator",
          "startPercent": 60,
          "endPercent": 100,
          "intentional": false,
          "visualDescription": "Animated counter: '45 min/deploy • $2K/mo idle • 12 config files'",
          "audioCues": [
            { "type": "sfx", "role": "hit", "anchorTime": 6.5, "assetRef": "vsa-hit" }
          ],
          "captions": [
            { "startOffset": 6.0, "endOffset": 7.3, "text": "45 min/deploy • $2K/mo idle", "intentional": false }
          ]
        }
      ]
    },
    {
      "sceneId": "scene-solution",
      "purpose": "solution",
      "startPercent": 25,
      "endPercent": 40,
      "shots": [
        {
          "shotId": "shot-solution-reveal",
          "purpose": "product-reveal",
          "startPercent": 0,
          "endPercent": 50,
          "intentional": false,
          "visualDescription": "Product logo animation, then clean dashboard showing successful deploy",
          "audioCues": [
            { "type": "sfx", "role": "transition", "anchorTime": 8.0, "assetRef": "vsa-transition" },
            { "type": "music", "scope": "timeline", "startTime": 8.0, "endTime": 30, "assetRef": "vsa-music-bed", "role": "background-bed", "crossfade": true }
          ],
          "captions": [
            { "startOffset": 7.8, "endOffset": 9.0, "text": "Deploy.io", "intentional": false },
            { "startOffset": 9.0, "endOffset": 9.7, "text": "Automate deploys. Save hours.", "intentional": false }
          ]
        },
        {
          "shotId": "shot-solution-value",
          "purpose": "value-proposition",
          "startPercent": 50,
          "endPercent": 100,
          "intentional": false,
          "visualDescription": "Dashboard with green checkmarks: 'Deploy in 2 min', 'Zero config', 'Auto rollback'",
          "audioCues": [],
          "captions": [
            { "startOffset": 9.7, "endOffset": 10.8, "text": "Deploy in 2 min", "intentional": false },
            { "startOffset": 10.8, "endOffset": 12.0, "text": "Zero config • Auto rollback", "intentional": false }
          ]
        }
      ]
    },
    {
      "sceneId": "scene-demo",
      "purpose": "demo",
      "startPercent": 40,
      "endPercent": 70,
      "shots": [
        {
          "shotId": "shot-demo-cli",
          "purpose": "cli-or-code",
          "startPercent": 0,
          "endPercent": 40,
          "intentional": false,
          "visualDescription": "Terminal: 'deploy init' → 'deploy push' → success output with URL",
          "audioCues": [
            { "type": "sfx", "role": "interface", "anchorTime": 12.2, "assetRef": "vsa-keystroke" },
            { "type": "sfx", "role": "interface", "anchorTime": 13.5, "assetRef": "vsa-keystroke" },
            { "type": "sfx", "role": "hit", "anchorTime": 15.0, "assetRef": "vsa-success" }
          ],
          "captions": [
            { "startOffset": 12.0, "endOffset": 13.0, "text": "$ deploy init", "intentional": false },
            { "startOffset": 13.2, "endOffset": 14.2, "text": "$ deploy push", "intentional": false },
            { "startOffset": 15.0, "endOffset": 15.6, "text": "✓ Deployed to https://app.example.com", "intentional": false }
          ]
        },
        {
          "shotId": "shot-demo-dashboard",
          "purpose": "dashboard-result",
          "startPercent": 40,
          "endPercent": 80,
          "intentional": false,
          "visualDescription": "Dashboard showing live metrics: build time 1m 42s, zero failures, auto-scaled",
          "audioCues": [],
          "captions": [
            { "startOffset": 15.6, "endOffset": 17.5, "text": "Build: 1m 42s • Zero failures", "intentional": false },
            { "startOffset": 17.5, "endOffset": 19.0, "text": "Auto-scaled 3→12 instances", "intentional": false }
          ]
        },
        {
          "shotId": "shot-demo-verify",
          "purpose": "verification",
          "startPercent": 80,
          "endPercent": 100,
          "intentional": false,
          "visualDescription": "Test suite passes, health check green, curl returns 200 OK",
          "audioCues": [
            { "type": "sfx", "role": "hit", "anchorTime": 20.5, "assetRef": "vsa-success" }
          ],
          "captions": [
            { "startOffset": 19.2, "endOffset": 20.5, "text": "Tests: 247 passed", "intentional": false },
            { "startOffset": 20.5, "endOffset": 21.0, "text": "Health: OK • curl 200", "intentional": false }
          ]
        }
      ]
    },
    {
      "sceneId": "scene-benefits",
      "purpose": "benefits",
      "startPercent": 70,
      "endPercent": 82,
      "shots": [
        {
          "shotId": "shot-benefits-metrics",
          "purpose": "metric-cards",
          "startPercent": 0,
          "endPercent": 60,
          "intentional": false,
          "visualDescription": "Animated counters: '10h saved/week', '99.99% uptime', '5x faster deploys'",
          "audioCues": [
            { "type": "sfx", "role": "rhythmic-accent", "anchorTime": 21.5, "assetRef": "vsa-counter" },
            { "type": "sfx", "role": "rhythmic-accent", "anchorTime": 22.5, "assetRef": "vsa-counter" },
            { "type": "sfx", "role": "rhythmic-accent", "anchorTime": 23.0, "assetRef": "vsa-counter" }
          ],
          "captions": [
            { "startOffset": 21.2, "endOffset": 22.2, "text": "10 hours saved/week", "intentional": false },
            { "startOffset": 22.2, "endOffset": 23.0, "text": "99.99% uptime", "intentional": false },
            { "startOffset": 23.0, "endOffset": 23.1, "text": "5x faster deploys", "intentional": false }
          ]
        },
        {
          "shotId": "shot-benefits-outcome",
          "purpose": "outcome-visual",
          "startPercent": 60,
          "endPercent": 100,
          "intentional": false,
          "visualDescription": "Team collaborating, chart trending up, relaxed developer",
          "audioCues": [],
          "captions": [
            { "startOffset": 23.2, "endOffset": 24.6, "text": "Focus on code, not infrastructure", "intentional": false }
          ]
        }
      ]
    },
    {
      "sceneId": "scene-cta",
      "purpose": "cta",
      "startPercent": 82,
      "endPercent": 94,
      "shots": [
        {
          "shotId": "shot-cta-primary",
          "purpose": "cta-primary",
          "startPercent": 0,
          "endPercent": 70,
          "intentional": false,
          "visualDescription": "Large button: 'Start Free Trial' with deploy.io URL and QR code",
          "audioCues": [
            { "type": "sfx", "role": "closing-resolution", "anchorTime": 25.0, "assetRef": "vsa-closing" }
          ],
          "captions": [
            { "startOffset": 24.7, "endOffset": 26.0, "text": "Start Free Trial", "intentional": false },
            { "startOffset": 26.0, "endOffset": 27.1, "text": "deploy.io/trial", "intentional": false }
          ]
        },
        {
          "shotId": "shot-cta-reinforce",
          "purpose": "cta-reinforcement",
          "startPercent": 70,
          "endPercent": 100,
          "intentional": false,
          "visualDescription": "Secondary: 'No credit card • 14-day trial • Cancel anytime'",
          "audioCues": [],
          "captions": [
            { "startOffset": 27.1, "endOffset": 28.0, "text": "No credit card • 14-day trial • Cancel anytime", "intentional": false }
          ]
        }
      ]
    },
    {
      "sceneId": "scene-brand-close",
      "purpose": "brand-close",
      "startPercent": 94,
      "endPercent": 100,
      "shots": [
        {
          "shotId": "shot-brand-logo",
          "purpose": "logo-animation",
          "startPercent": 0,
          "endPercent": 60,
          "intentional": false,
          "visualDescription": "Logo animation with sonic branding, tagline fade-in",
          "audioCues": [
            { "type": "music", "scope": "timeline", "startTime": 28.5, "endTime": 30.0, "assetRef": "vsa-music-bed", "role": "background-bed", "crossfade": true }
          ],
          "captions": [
            { "startOffset": 28.2, "endOffset": 29.2, "text": "deploy.io — Deploy without the drama", "intentional": false }
          ]
        },
        {
          "shotId": "shot-brand-url",
          "purpose": "end-frame",
          "startPercent": 60,
          "endPercent": 100,
          "intentional": false,
          "visualDescription": "Static end frame: logo, deploy.io, GitHub, Twitter handles",
          "audioCues": [],
          "captions": []
        }
      ]
    }
  ]
};