<h1 align="center">
  <br>
  VisualSkills
  <br>
</h1>

<h4 align="center">Production intelligence for AI-agent commercial video — rights-aware audio, evidence-backed claims, and measured delivery QA around Remotion.</h4>

<p align="center">
  <img src="https://img.shields.io/badge/Node.js-current%20LTS-blue" alt="Node.js (current LTS)">
  <img src="https://img.shields.io/badge/tests-772%20passing-brightgreen" alt="Tests: 772 passing">
  <img src="https://img.shields.io/badge/Remotion-4.x%20integration-purple" alt="Remotion 4 integration">
  <img src="https://img.shields.io/badge/workflow-9%20stages-blueviolet" alt="Nine-stage workflow">
  <img src="https://img.shields.io/badge/audio-rights%20pipeline-orange" alt="Audio rights pipeline">
  <img src="https://img.shields.io/badge/QA-production%20validators-red" alt="Production QA validators">
</p>

<p align="center">
  <b>AI-assisted commercial video production</b> — brief, claims, creative direction, storyboard, sound plan, assets, Remotion handoff, QA, final report.
  <br>VisualSkills is the production intelligence around the render; <a href="https://www.remotion.dev">Remotion</a> is the deterministic rendering engine.
  <br><br>
  Agents load the single <a href=".agents/skills/visualskills/SKILL.md"><code>visualskills</code> Agent Skill</a> to run the workflow — <b>autonomous</b> end-to-end, or <b>assisted</b> with human approval gates.
  <br>Evidence-backed claims · Fail-closed rights · Deterministic audio selection · Measured delivery QA.
</p>

---

**Quick links:** [Quick Start](#quick-start) · [Prerequisites](#prerequisites-and-installation) · [Architecture](#architecture-and-design-philosophy) · [VisualSkills vs Remotion](#visualskills-vs-remotion-responsibilities) · [Nine-Stage Workflow](#available-workflows) · [Configuration](#configuration) · [Audio Catalogue](#audio-catalogue-music-and-sfx) · [Claims and Evidence](#claims-and-evidence-management) · [Asset Rights](#asset-provenance-and-rights-management) · [Production QA](#production-qa-and-validation) · [Sample Project](#sample-project) · [Usage Guide](docs/USAGE.md) · [Agent Skill](.agents/skills/visualskills/SKILL.md) · [Schema Governance](#schema-version-governance) · [Known Limitations](#known-limitations)

**Key docs:** [`docs/USAGE.md`](docs/USAGE.md) · [`AGENTS.md`](AGENTS.md) · [`.agents/skills/visualskills/SKILL.md`](.agents/skills/visualskills/SKILL.md) · [`prompts/`](prompts/)

---

VisualSkills is an open-source production-intelligence toolkit for AI agents
that plan and produce commercial videos — ads, promos, product videos,
explainers — with [Remotion](https://www.remotion.dev). It owns everything
*around* the render: brief interpretation, creative direction, storyboards,
rights-aware audio selection, claims/evidence discipline, delivery-profile
targets, and production QA. Remotion remains the deterministic composition
and rendering engine, and its official Agent Skills remain authoritative for
all Remotion implementation.

VisualSkills does not render video by itself, does not generate media, and
never treats an asset as licensed merely because it exists in a folder.

**New here?** Start with the [Usage Guide](docs/USAGE.md) for an end-to-end
walkthrough, or jump to [Quick start](#quick-start) below.

> **In plain words:** VisualSkills helps an AI agent plan and produce
> commercial videos (ads, promos, explainers) with Remotion — without
> inventing claims, using unlicensed music, or guessing quality.
> **Start:** clone this repo into your Remotion project, copy
> `visualskills.config.example.json` to `visualskills.config.json`, then
> ask your agent: *"Use the VisualSkills skill to make a 30-second ad for my product."*
> (details in [Quick start](#quick-start) and the [Usage Guide](docs/USAGE.md)).
> **Checking a finished video:** `qa run` (production readiness) and
> `inspect run` (render inspection) tell you pass/fail with evidence.

## Status

Implemented and usable: the full pipeline from brief to QA — configuration,
audio catalogue/rights/selection, claims evidence discipline, media + audio
analysis, editorial assembly, all 35 genre profiles, unified production QA
(`qa run`), render inspection + revision workflow, hardware-aware execution,
and a complete sample SaaS commercial. **772 tests pass.**

The sample commercial's audio is silent placeholder audio, so its loudness
checks fail until real mastered audio is supplied — see
[Known limitations](#known-limitations). The 30-second SaaS commercial is the
pipeline's first validation milestone, **not** a duration limit: production
durations are whatever the brief requests (6 s to multi-minute and beyond).

## What problem does it solve?

AI-generated ad production tends to fail in predictable, expensive ways:
invented product claims, music used without the right licence, assets chosen
by folder browsing at render time, and "QA" that reports measurements nobody
made. VisualSkills replaces improvisation with records:

- Every factual claim traces to examined evidence, or it does not ship.
- Every audio/visual asset carries separate classification, selection status,
  rights status, permitted uses, and provenance — evaluated fail-closed.
- Audio is selected deterministically through a catalogue before rendering,
  never browsed or generated during a render.
- Delivery targets (loudness, true peak, codecs, dimensions) come from
  configurable profiles, and QA reports only values a tool actually measured.

## Architecture and design philosophy

Lean by design (see `AGENTS.md` for the binding rules):

- **One skill.** `.agents/skills/visualskills/SKILL.md` is the only
  VisualSkills skill and the production entry point. Prompts, profiles, and
  config are data, not extra skills.
- **Data over code.** Industries, video types, styles, aspects, palettes and
  delivery profiles are JSON profiles validated against schemas.
- **Deterministic modules.** Anything that must be exact — inventory,
  catalogue, rights evaluation, selection, QA measurement — is a tested
  script with stable output. Identical inputs give identical outputs.
- **Fail closed.** Missing rights evidence, unknown assets, unverified
  claims, and missing measurements block delivery rather than passing
  silently.
- **No duplicated Remotion.** Composition, animation, captions rendering,
  sequencing and rendering belong to the official Remotion skills.
- **Read-only sources.** Configured audio libraries are never modified,
  moved, renamed, or deleted. Generated catalogues go to project-local
  output directories only.

```mermaid
flowchart LR
    subgraph VS["VisualSkills — production intelligence"]
        A["Brief, claims<br/>& creative direction"]
        B["Storyboard &<br/>sound plan"]
        C["Audio catalogue,<br/>rights & selection"]
        D["Delivery profiles<br/>& QA validators"]
        A --> B --> C --> D
    end
    subgraph REM["Remotion — rendering engine<br/>(official Agent Skills)"]
        R["Compositions, animation,<br/>captions, rendering"]
    end
    D -->|"handoff: timed elements,<br/>placed assets, targets"| R
    R -->|"rendered files"| D
```

## VisualSkills vs Remotion responsibilities

| VisualSkills owns | Official Remotion skills own |
| --- | --- |
| Brief intake, research, claims register | Composition/React implementation |
| Creative direction, storyboard, sound plan | Sequencing, animation, interpolation |
| Audio catalogue, rights evaluation, selection | Audio/video placement and playback |
| Delivery profiles and QA validators | Caption rendering (`remotion-captions`) |
| Production coordination and reporting | Rendering, stills, Studio (`remotion-render`) |

Implementation is delegated: load the installed official Remotion skills
(e.g. `remotion-markup`, `remotion-captions`, `remotion-render`) for all
technical Remotion decisions. VisualSkills specifies *what* must appear and
*when*; Remotion decides *how*.

## Prerequisites and installation

- **Node.js** (current LTS; native ES modules + `node:test`). No third-party
  runtime dependencies for the toolkit itself.
- **ffmpeg/ffprobe** on `PATH` — required by media probing/scene
  detection, the production QA validator, render inspection, and
  hardware verification/benchmarks.
- **Python 3** (with `scripts/analyze/requirements.txt`, incl. librosa) —
  required only for `analyze audio`; everything else is Node-only.
- For rendering the sample (or your own compositions): a Remotion project —
  the sample's dependencies (Remotion 4, React 18) install via npm.
- Audio inventory requires `O_NOFOLLOW`; supported on Linux/macOS and
  **fails closed** elsewhere (e.g. Windows).

There is no package to install for the toolkit: clone/copy this repository
into (or alongside) your project and invoke the modules/prompts from there.
The sample project in `examples/sample-saas-ad/` is self-contained after
`npm install`.

### Set up a Remotion project (and optionally this audio library)

Remotion's own documentation is authoritative for Remotion itself:
**<https://www.remotion.dev/docs>**. Create a Remotion project (use any
directory name instead of `my-video`), install the official Remotion Agent
Skills, and start the dev server:

```bash
npx create-video@latest --yes --blank my-video
cd my-video
npx remotion skills add
npm run dev
```

For audio, you can use the companion library — clone
<https://github.com/manojxshrestha/audio-library> into your Remotion
project directory — or bring your own custom library instead:

```bash
# inside your Remotion project directory (e.g. my-video/)
git clone https://github.com/manojxshrestha/audio-library
```

Then point VisualSkills at whichever library you chose via
`audioSources` (`path` or `pathEnv`, see [Configuration](#configuration)
and the [Usage Guide](docs/USAGE.md)). Remember: presence in a library is
not a licence — rights are still verified per asset at selection time.

### Run the workflow with OpenCode

Install [OpenCode](https://opencode.ai) in another terminal, then open it
inside your Remotion project directory and pick the best model available
to you for making videos with the VisualSkills prompts/skill:

```bash
curl -fsSL https://opencode.ai/v2/install | bash
source ~/.bashrc
cd my-video        # your Remotion project directory
opencode
```

Then ask the agent to use the VisualSkills skill — you do **not** need to
feed it the nine prompt files yourself; the skill loads automatically (or
name its path once, e.g. `~/VisualSkills/.agents/skills/visualskills/SKILL.md`,
if VisualSkills is cloned outside your project) and the agent reads
`prompts/01-…09-*.md` on its own. See
[Using the nine prompts](docs/PROMPTS.md) and the
[Usage Guide](docs/USAGE.md). `npm run dev`, started in your Remotion
project directory above, serves the Remotion Studio preview while the
agent works: open the printed Local URL (e.g. `http://localhost:3000`) to
use the Studio dashboard — select a composition, play/scrub the timeline,
step frame by frame, and inspect layout, captions, and sync (press `s` in
the dev terminal to open Studio). See the
[Usage Guide](docs/USAGE.md#the-remotion-studio-dashboard) for the full
`npm run dev` output and what the dashboard is for.

## Quick start

```bash
# 1. Run the test suite (no dependencies needed)
node --test tests/**/*.test.mjs

# 2. Explore the sample project
cd examples/sample-saas-ad
npm install
npm run studio          # preview compositions in Remotion Studio
node ../../scripts/qa/index.mjs qa-config.json   # QA the 9:16 render (preview mode)
node ../../scripts/qa/index.mjs qa-config-16x9.json
```

## Command line (CLI)

One deterministic CLI drives the whole pipeline — no install needed:

```bash
node scripts/cli/index.mjs [global-flags] <subcommand> [args]
node scripts/cli/index.mjs <subcommand> --help   # exact flags for any command
```

Every command prints one JSON object to **stdout (exit 0)** or **stderr
(exit 1)**. Outputs are deterministic (seed-derived timestamps, sorted
keys, content hashes). Common global flags: `--project-root=DIR`,
`--config=PATH`, `--manifest=PATH`, `--seed=STRING`, `--dry-run`,
`--log-level=LEVEL`. Paths must stay inside the project root.
Full example sessions are in the [Usage Guide](docs/USAGE.md).

| Command | What it does |
| --- | --- |
| `init` | Create `production-manifest.json` |
| `manifest add / resolve` | Register / look up artefacts by `id:scope` |
| `brief create / validate` | Create and validate the IntakeBrief |
| `claims create / validate / resolve` | Claims register lifecycle |
| `analyze probe` | ffprobe media files → MediaIndex (SHA-256, duration, streams) |
| `analyze scenes` | FFmpeg scdet shot detection → MediaIndex shots |
| `analyze audio` | librosa tempo/beats/sections/loudness → AudioAnalysis |
| `editorial create` | Assemble EditorialPlan from brief+claims+media+audio (**`--genre-id` required**) |
| `editorial validate / resolve` | Structural + cross-reference gating; resolve registers the plan |
| `genre list / show / validate` | 35 genre profiles, completeness validation (`--strict`) |
| `genre resolve / recommend` | Genre↔brief compatibility; genre advice for a plan (advisory) |
| `qa run` | Unified evidence-based QA → deterministic report, exit 1 iff blocked |
| `qa freshness` | Exit 1 if a QA report no longer matches its inputs (media bytes included) |
| `inspect run / validate / resolve` | Stage-08 render inspection (technical/visual/editorial findings) |
| `revision plan / validate / feedback / check` | RevisionRequest lifecycle with append-only history |
| `hardware detect / verify / profile / benchmark` | Capability detection, execution verification, `auto/cpu/gpu` profiles, measured benchmarks |

## Project structure

```
VisualSkills/
├── AGENTS.md                  # binding architecture & safety rules (read first)
├── README.md                  # this file
├── docs/USAGE.md              # end-to-end usage guide
├── visualskills.config.example.json
├── .agents/skills/visualskills/SKILL.md   # the one production skill
├── prompts/                   # nine workflow stage prompts (01–09)
├── profiles/                  # industry + video-type profiles, styles, aspects
│   ├── genre.schema.json      # genre profile schema (schema 1.0, 38 required fields + Phase-8 sections)
│   ├── video-types/<category>/ # 35 production-complete genre profiles
│   └── orphaned-genres/     # quarantined non-taxonomy profiles (not loaded)
├── config/
│   ├── audio-policy.json      # rights/selection policy (schema 1.9)
│   └── delivery-profiles.json # delivery targets (schema 1.0)
├── audio/palettes.json        # sonic palettes (schema 1.0)
├── runtime/                   # empty by design (no justified runtime helper yet)
├── scripts/
│   ├── analyze/               # media probe, scene detection (Phase 2a), audio analysis (Phase 2b)
│   ├── audio/                 # config, inventory, catalog, rights, selection, palette, writer
│   ├── delivery/profile.mjs   # delivery-profile loading/resolution
│   ├── cli/                   # deterministic CLI (Phases 1–8: genre, qa, inspect, revision, hardware)
│   ├── editorial/             # Phase 3 editorial intelligence + plan validation
│   ├── genre/registry.mjs     # genre taxonomy, loading, completeness validation, enhancer
│   ├── inspect/               # Phase 6 render inspection + revision workflow
│   ├── hardware/              # Phase 7 capability detection, registry, execution profiles
│   └── qa/                    # legacy QA validators + runner, production QA, validate-inspection (+ utils)
├── tests/                     # 772 tests (audio, delivery, profiles, qa, analyze, cli, lint, genre, hardware, inspect)
└── examples/
    └── sample-saas-ad/        # complete sample Remotion project + QA configs
```

## Available workflows

### The nine-stage production workflow (via the VisualSkills skill)

1. **Intake** (`prompts/01-intake.md`) — structured brief; nothing invented.
2. **Research & claims** (`prompts/02-research-and-claims.md`) — evidence-backed claims register.
3. **Creative direction** (`prompts/03-creative-direction.md`) — one concept, aspect strategies.
4. **Storyboard** (`prompts/04-storyboard.md`) — scenes/shots/text/cue points (canonical timing model).
5. **Audio direction** (`prompts/05-audio-direction.md`) — catalogue + rights + deterministic selection per cue.
6. **Asset prompts** (`prompts/06-asset-prompts.md`) — supplied/generated/designable asset plans + provenance.
7. **Remotion handoff** (`prompts/07-remotion-handoff.md`) — implementation package for the Remotion skills; preview, then final render.
8. **Quality assurance** (`prompts/08-quality-assurance.md`) — document, automated-technical, and manual checks.
9. **Final report** (`prompts/09-final-report.md`) — truthful delivery account; never upgrades a QA result.

Working modes: **autonomous** (default — run all stages, stop at the final
report) and **assisted** (pause for approval after concept, storyboard,
preview, and before final render). Nothing is ever published by VisualSkills.

### Deterministic module workflows

- Configure → inventory → catalogue → rights evaluation → selection
  (`scripts/audio/*.mjs`, used as library APIs).
- Render → QA: `node scripts/qa/index.mjs <qa-config.json>` aggregates the
  production, rights, claims, and sync validators.
- The sample project's render scripts (`npm run render`, `render:9x16`,
  `render:16x9`) delegate to the Remotion CLI.

## Configuration

Copy `visualskills.config.example.json` to `visualskills.config.json` in your
project root. Relative paths resolve against that root.

| Field | Required | Notes |
| --- | --- | --- |
| `schemaVersion` | yes | Must be `"1.0"` (enforced). |
| `projectId`, `seed` | no | Non-empty strings when present. |
| `visualskillsDir`, `catalogDir`, `publicAssetsDir` | yes | Directories (relative to project root). |
| `deliveryProfile` | no | Delivery profile id, or `null`. |
| `executionProfile` | no | `auto` \| `cpu` \| `gpu` hardware execution profile (Phase 7); absent means `auto`. |
| `audioSources` | yes | Array (may be `[]`); each entry: `id` plus exactly one of `path` / `pathEnv`. |

`pathEnv` names an environment variable holding the **complete** audio-source
root. A missing variable lands the source in `unavailableAudioSources` (not an
error, not scanned). Sources are read-only.

### Profiles and delivery configurations

- **Industry/video-type/style/aspect profiles** (`profiles/`) are data
  describing pacing, structure, vocabularies and constraints; merge order is
  industry → video type → style → aspect → brief → user overrides.
- **Delivery profiles** (`config/delivery-profiles.json`, schema `1.0`):
  `social-vertical-1080p` (9:16, final), `social-landscape-1080p` (16:9,
  final), `broadcast-landscape-1080p` (16:9, 25 fps, final),
  `preview-vertical-720p`, `preview-landscape-720p` (preview class only).
  Profiles define dimensions, frame rate, container/codecs and audio targets
  (integrated loudness + tolerance, true-peak limit, LRA production default,
  channels, sample rate) — never duration.

## Audio catalogue, music and SFX

Pipeline (library APIs in `scripts/audio/`):

```js
import { loadVisualSkillsConfig } from "./scripts/audio/config.mjs";
import { buildAudioInventory } from "./scripts/audio/inventory.mjs";
import { buildAudioCatalog } from "./scripts/audio/catalog.mjs";
import { evaluateAudioRights } from "./scripts/audio/rights.mjs";
import { selectAudioAssets } from "./scripts/audio/selection.mjs";
import { writeAudioCatalog, readAudioCatalog } from "./scripts/audio/write-catalog.mjs";

const config = loadVisualSkillsConfig(process.cwd());
const inventory = await buildAudioInventory(config);       // read-only scan, SHA-256 per file
const catalog = buildAudioCatalog(inventory);              // in-memory records (catalogSchemaVersion 1.0)
const evaluated = evaluateAudioRights(catalog, policy, productionContext);
const { selected } = selectAudioAssets(evaluated, { requestedUse: "commercial-advertising", kind: "music" });
await writeAudioCatalog({ projectRoot: process.cwd(), requestedUses: ["commercial-advertising"] });
```

Key rules: never browse audio folders directly — select only through the
catalogue; keep **classification**, **selectionStatus**, **rightsStatus**,
and **permittedUses** independent; `candidate` is a workflow state, never a
licence; `internal-testing`/`development-preview` never satisfy commercial
use; empty selection → silence is a valid outcome. Rights declarations are
project-local, hash-scoped, and **user declarations are reported as
user-attested, never as independently verified**. Supplied voice recordings
are supported; generated TTS is not (v1).

## Claims and evidence management

Intake records every factual statement as an unverified candidate. The
claims stage assigns statuses only as strong as the evidence that genuinely
exists (`verified`, `verified-with-qualifier`, `unsubstantiated`,
`contradicted`, `requires-legal-review`, `not-assessable`) and records the
exact approved on-screen wording. QA then binds that register to
`claim-registry.json` (`schemaVersion: "1.0"`): only `verificationStatus:
"verified"` passes, evidence needs reviewed attestations, and local evidence
files are SHA-256-checked (URL evidence is reported as not locally
verifiable). Sample-project claims are illustrative only, require verified
sample identity (trusted registry path, see the Usage Guide), and are always
rejected in final delivery mode.

## Asset provenance and rights management

Visual assets are tracked in a provenance manifest (`asset-provenance.json`,
schema `1.0`): file path (relative to the manifest), source/route, licence,
permitted uses, verification evidence with reviewer attestations, SHA-256,
restrictions, and sample flags. QA enforces permitted uses, reviewed
evidence, file existence, and sample-in-final rejection. **Restriction
entries are now evaluated** against the production context (territory
allow-only/deny with corrected `WORLDWIDE` semantics, client/platform/
channel, term dates, attribution); `manual-review` restrictions are
permanent blockers with no attestation bypass, and malformed entries or
missing context fail closed.

## Production QA and validation

> The commands below are the **legacy prompt-workflow validators**
> (storyboard/production-spec artefacts). For CLI-pipeline productions use
> `qa run` (see [CLI — `qa run`](#qa-run--unified-evidence-based-production-qa-phase-5)),
> which recomputes readiness from IntakeBrief/Claims/MediaIndex/AudioAnalysis/
> Genre/EditorialPlan evidence and is the authoritative readiness gate.

```bash
node scripts/qa/index.mjs <qa-config.json>           # all four validators
node scripts/qa/validate-production.mjs <video> <deliveryProfileId> <expectedSeconds> [tolerance]
node scripts/qa/validate-rights.mjs <spec> <audioCatalogue> <visualProvenance> <preview|final> <requiredUse...>
node scripts/qa/validate-claims.mjs <claimRegistry> [--production-spec=<path>] [--allow-sample] [--trusted-sample-registry=<path>]
node scripts/qa/validate-sync.mjs <storyboard> <spec> <durationSeconds> [--audio-catalogue=<path>] [--visual-provenance=<path>] [--delivery-mode=final] [--rendered-sync-evidence=<path>]
```

- **production**: ffprobe/ffmpeg measurements vs the delivery profile
  (resolution, fps, codecs, duration, loudness, true peak; LRA informational).
- **rights**: audio catalogue eligibility + visual provenance checks.
- **claims**: registry/evidence verification incl. sample-identity rules.
- **sync**: storyboard/spec structure — percentage coverage, caption/SFX/
  music bounds, music-overlap/crossfade rules, asset references. It does
  **not** verify perceived A/V sync in rendered media; that is the manual
  `renderedSync` inspection (required in final mode, attestation-based).

QA paths in the config resolve relative to the config file's directory.
Exit code is non-zero unless every validator passes. Failures are findings
to fix and re-run — thresholds are never lowered to make a check pass.

## Sample project

`examples/sample-saas-ad/` is a complete Remotion project (compositions
`SaaSCommercial9x16`, `SaaSCommercial16x9`) plus its QA artefacts
(`src/storyboard.json`, `production-spec.json`, `claim-registry.json`,
`audio-catalog.json`, `asset-provenance.json`) and two QA configs. In
preview mode its rights/claims/sync validators pass; production fails only
because the bundled audio is silent placeholder WAVs (see Limitations).

## Schema-version governance

Versions are **per-contract, not global** (policy: `AGENTS.md` §14). New
contracts default to `1.0`; content-only edits never increment; increments
require an actual contract change with a recorded reason; legitimate
existing versions are preserved — notably `config/audio-policy.json` remains
at **`1.9`**, and the audio catalogue remains at **`1.0`**
(`catalogSchemaVersion`). Validators/consumers check declared versions
against their authoritative supported sets and reject unsupported, missing,
or malformed versions.

## Known limitations

- Sample audio is silent placeholder audio (identical 5.3 MB WAVs): sample
  loudness/true-peak QA fails until real mastered audio is supplied.
- No audio classifier: catalogue records start unclassified; selection needs
  classification data supplied upstream.
- Inventory scanning fails closed on platforms without `O_NOFOLLOW` (Windows).
- No text-to-speech or voice cloning (v1); use supplied voice recordings or captions.
- No provider integrations: media generation is prompt/spec only, never at render time.
- No lip-sync/perceived A/V-sync detection: inspection automates beat-anchor
  and cut alignment, but lip-sync and perceived sync remain human review.
- No OCR/text-bbox or composition judgement in inspection: safe-area and
  readability checks are reported unevaluated, never passed silently.
- Reviewer attestation for rights is a human approval record, not
  cryptographic authentication; hash integrity holds at QA/freshness-check
  time (TOCTOU applies to later rendering).
- `manual-review` visual restrictions always block — by design, until replaced with structured restrictions in source data.

## Troubleshooting

- **`schemaVersion … is not supported`** — your document declares a version the consumer doesn't support; align it with the contract's supported set (audio policy `1.9`, QA report `1.1`, everything else `1.0` today). Pre-1.1 QA reports fail freshness closed and must be regenerated with `qa run`.
- **QA path not found** — QA config paths resolve relative to the *config file*, not your shell cwd.
- **Audio source unavailable** — check the `pathEnv` variable is set; see `unavailableAudioSources`.
- **Selection returns empty** — expected when no declaration covers the requested use; check rights declarations/context rather than loosening statuses.
- **Loudness `-inf`** — the render's audio is silent (placeholder audio); supply mastered audio.
- **Final-mode sync failure** — supply a full-render `renderedSyncEvidence` record (see Usage Guide) or stay in preview mode.

## Detailed documentation

- [Usage Guide](docs/USAGE.md) — end-to-end workflow with commands and QA report reading.
- [How VisualSkills Works](docs/WORKFLOW.md) — step-by-step stages 0–9, gates, artefact map, and correction loops.
- [Using the Nine Prompts](docs/PROMPTS.md) — how to run the prompt workflow via the skill or stage by stage.
- [Rendering](docs/RENDERING.md) — high-spec vs low-spec render plans, concurrency by RAM, and verification; plus [giving WSL more RAM](docs/WSL-MORE-RAM.md) on low-spec machines.
- [`AGENTS.md`](AGENTS.md) — binding architecture, safety, rights, claims, and versioning rules.
- [`.agents/skills/visualskills/SKILL.md`](.agents/skills/visualskills/SKILL.md) — the production orchestrator skill.
- [`prompts/`](prompts/) — the nine stage prompts (01-intake … 09-final-report).
- Remotion itself: the official Remotion documentation and the installed official Remotion Agent Skills are authoritative for all Remotion functionality.

---

- Remotion is used under the [Remotion Free License](https://www.remotion.dev/pricing) — check your eligibility before commercial rendering.
- VisualSkills itself is MIT-licensed (see [LICENSE](LICENSE)).
- Everything else in this repo is free/open-source (Node standard library, React/TypeScript, NumPy/SciPy/librosa) with no paid services.
