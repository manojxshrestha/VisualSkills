# VisualSkills Usage Guide

End-to-end guide to producing a commercial video with VisualSkills, from
setup to delivery. Every command, path, and config field below matches the
current implementation. For the binding rules see [`AGENTS.md`](../AGENTS.md);
for the orchestrated workflow see the
[VisualSkills skill](../.agents/skills/visualskills/SKILL.md). For a detailed
stage-by-stage explanation of how the whole system works — inputs, outputs,
gates, and artefact flow — see [How VisualSkills Works](WORKFLOW.md).

## Contents

- [1. Terminology and responsibilities](#1-terminology-and-responsibilities)
- [2. Initial setup](#2-initial-setup)
- [3. Create a project](#3-create-a-project)
- [Using the nine prompts](#using-the-nine-prompts) · [Prompts guide](PROMPTS.md)
- [4. Stages 1–2: Intake and claims](#4-stages-12-intake-and-claims)
- [5. Stages 3–4: Creative direction and storyboard](#5-stages-34-creative-direction-and-storyboard)
- [6. Stage 5: Audio selection and rights](#6-stage-5-audio-selection-and-rights)
- [7. Stage 6: Assets and provenance](#7-stage-6-assets-and-provenance)
- [8. Stage 7: Remotion implementation and preview](#8-stage-7-remotion-implementation-and-preview)
- [9. Human inspection and approval](#9-human-inspection-and-approval)
- [10. Final rendering](#10-final-rendering)
- [11. Stage 8: Production QA](#11-stage-8-production-qa)
- [12. Reading QA reports and resolving failures](#12-reading-qa-reports-and-resolving-failures)
- [13. Stage 9: Final report and delivery](#13-stage-9-final-report-and-delivery)
- [14. Sample project walkthrough](#14-sample-project-walkthrough)
- [15. CLI production pipeline (Phases 1–4.1)](#15-cli-production-pipeline-phases-14-1)
- [16. Troubleshooting](#16-troubleshooting)

## 1. Terminology and responsibilities

- **VisualSkills** owns briefs, claims, creative/storyboard/sound plans,
  audio catalogue + rights + selection, delivery profiles, QA, and reporting.
- **Remotion** (via its official Agent Skills, installed in your project)
  owns all composition code, animation, caption rendering, sequencing, and
  rendering. VisualSkills never specifies React/Remotion APIs.
- **Delivery** means local render files handed to you for review.
  VisualSkills never publishes or distributes anything.
- Modes: **autonomous** (default; all stages run, stopping at the final
  report) and **assisted** (human approval gates after concept, storyboard,
  preview, and before final render). QA modes are separate: a QA run is
  either `preview` or `final` (`deliveryMode` in the QA config).

## End-to-end workflow at a glance

```mermaid
flowchart TD
    S0["Setup & project config"] --> S1["1 · Intake"]
    S1 --> S2["2 · Research & claims"]
    S2 --> S3["3 · Creative direction"]
    S3 --> S4["4 · Storyboard"]
    S4 --> S5["5 · Audio direction<br/>(catalogue + rights + selection)"]
    S4 --> S6["6 · Asset prompts<br/>& provenance"]
    S5 --> S7["7 · Remotion handoff"]
    S6 --> S7
    S7 --> P1["Remotion implementation"]
    P1 --> P2["Preview render"]
    P2 --> P3{"Human inspection<br/>& approval"}
    P3 -->|"assisted: pause here<br/>until approved"| P4["Final render"]
    P3 -->|"autonomous: proceed<br/>if no blocking issue"| P4
    P4 --> S8["8 · Production QA<br/>(production · rights · claims · sync)"]
    S8 -->|"fail / incomplete"| FIX["Fix at owning stage<br/>& re-render"]
    FIX --> S8
    S8 -->|"passed"| S9["9 · Final report & delivery"]
    S1 -.->|"blocked"| STOP["Stop — report blocker"]
    S2 -.->|"blocked"| STOP
```

A `blocked` stage stops the workflow; blocked stages never proceed
downstream. QA failure returns only the affected work to its owning stage;
measurements are never reused across renders.

## 2. Initial setup

> **New to VisualSkills?** Start with
> [Start here: install, run, and give your first prompt](WORKFLOW.md#start-here-install-run-and-give-your-first-prompt)
> in How VisualSkills Works — install → run → first prompt in plain,
> copy-paste steps. Everything below is the same material in developer detail.

Prerequisites: Node.js (current LTS), and `ffmpeg`/`ffprobe` on `PATH` for
QA measurement. No third-party dependencies are needed for the toolkit
modules or tests.

```bash
git clone https://github.com/manojxshrestha/VisualSkills.git
cd VisualSkills
node --test tests/audio/*.test.mjs tests/delivery/*.test.mjs tests/profiles/*.test.mjs tests/qa/*.test.mjs # 420 tests, all passing
```

Optional Remotion skills: if your consumer project uses Remotion, install
the official skills there (e.g. `npx remotion skills add`) and inventory
what is actually installed — VisualSkills names only installed skills and
never assumes a path.

### Set up a Remotion project (recommended starting point)

Remotion's own documentation is authoritative for Remotion itself:
**<https://www.remotion.dev/docs>**. Create a Remotion project (use any
directory name instead of `my-video`), install the official Remotion Agent
Skills, and start the dev server inside that directory:

```bash
npx create-video@latest --yes --blank my-video
cd my-video
npx remotion skills add
npm run dev
```

### Audio library: companion repo or your own

For audio you can use the companion library — clone
<https://github.com/manojxshrestha/audio-library> into your Remotion
project directory — or bring your own custom library instead:

```bash
# inside your Remotion project directory (e.g. my-video/)
git clone https://github.com/manojxshrestha/audio-library
```

Then point `audioSources` in your `visualskills.config.json` (§3) at
whichever library you chose (`path`, or `pathEnv` naming an environment
variable with the library root). Presence in a library is not a licence —
rights are verified per asset at selection time (§6).

Audio sources are optional: with zero configured sources you can still plan
a production, using production-supplied audio or deliberate silence.

### Make videos with OpenCode + the VisualSkills prompts

Install OpenCode in another terminal, then open it inside your Remotion
project directory and pick the best model available to you for making
videos with the VisualSkills skill/prompts:

```bash
curl -fsSL https://opencode.ai/v2/install | bash
source ~/.bashrc
cd my-video        # your Remotion project directory
opencode
```

`npm run dev` (started above, inside the project directory) serves the
Remotion Studio preview while opencode works. How to drive the nine
prompts from there is covered in [Using the nine prompts](PROMPTS.md).

## 3. Create a project

Copy the example config into your project root, then edit `projectId`,
`seed`, the directory fields, and `audioSources` for your project:

```bash
cp VisualSkills/visualskills.config.example.json ./visualskills.config.json
```

A consumer project holds its own `visualskills.config.json` at its root:

```json
{
  "schemaVersion": "1.0",
  "projectId": "my-ad",
  "seed": "my-ad-seed-1",
  "visualskillsDir": "./VisualSkills",
  "catalogDir": "./vs/catalog",
  "publicAssetsDir": "./public/vs-assets",
  "deliveryProfile": null,
  "audioSources": [
    { "id": "external-library", "pathEnv": "VS_AUDIO_HOME" }
  ]
}
```

That file starts from [`visualskills.config.example.json`](../visualskills.config.example.json) in this repository.
`schemaVersion` must be `"1.0"` (enforced). `pathEnv` names an environment
variable whose value is the complete source root; an unset variable puts the
source in `unavailableAudioSources` (reported, not an error). Configured
sources are **read-only** — VisualSkills never moves, renames, edits, or
deletes source audio, and never deletes duplicates.

Verify your config loads:

```js
import { loadVisualSkillsConfig } from "./VisualSkills/scripts/audio/config.mjs";
const config = loadVisualSkillsConfig(process.cwd());
console.log(config.audioSources, config.unavailableAudioSources);
```

## Using the nine prompts

The nine prompts are agent stage templates, not CLIs. Run them either via
the VisualSkills skill (recommended, autonomous or assisted) or stage by
stage, feeding each stage's output into the next — full instructions and
the stage/input/output table are in the dedicated
[Prompts guide](PROMPTS.md).

## 4. Stages 1–2: Intake and claims

These stages are agent/prompt-driven (`prompts/01-intake.md`,
`prompts/02-research-and-claims.md`, or the skill orchestrating them).
Automated parts: none — these are judgement stages with strict output
contracts.

**Intake** produces an `IntakeBrief`: objective, audience, product, primary
CTA, requested duration (any length; never assume 30 s), aspects and their
delivery profiles, claim candidates recorded verbatim as `unverified`,
supplied assets, a draft production context (intended uses, territories,
platforms, dates), assumptions, and blocking issues. A blocked brief is a
correct result and stops downstream work.

**Claims** produces a `ClaimsRegister`. Each claim gets a category
(functional, performance, comparative, …) and a status driven by evidence
that was actually examined:

- `verified` / `verified-with-qualifier` — usable on screen, only in the
  recorded `approvedWording` (qualifier attached);
- `unsubstantiated`, `contradicted`, `requires-legal-review`,
  `not-assessable` — not usable.

For QA, this binds to `claim-registry.json` (`schemaVersion: "1.0"`):
claims carry `claimId`, `wording`, `claimType`, `evidenceReferences`,
`verificationStatus` (only `"verified"` passes), `qualification`, `sample`;
evidence carries `evidenceId`, `provenanceType` (one of the validator's
allowed values, e.g. `product-documentation`, `dated-internal-study`),
`location`, `hash` (`sha256:<hex>` — actually verified for local files;
URL evidence is reported as not locally verifiable), and a `review` with
examined/independence attestations. **Sample-project claims** (`sample:
true`) are illustrative only: identity requires the designated
`projectId` (`visualskills-sample-saas-ad`) **and** a trusted registry path
(`trustedSampleRegistryPath` in the QA config, compared by canonical
`realpath`); in final delivery mode they are always rejected.

## 5. Stages 3–4: Creative direction and storyboard

**Creative direction** (`prompts/03-creative-direction.md`) selects one
concept built only on approved claim wording, with per-aspect strategies
(layouts are recomposed per aspect, never centre-cropped) and narrative
beats whose percentages total 100. In assisted mode it pauses at
`awaiting-approval`.

**Storyboard** (`prompts/04-storyboard.md`) is the timing authority. The
QA-consumed `storyboard.json` shape uses scene `startPercent`/`endPercent`
(of total duration), shot scene-relative percentages, caption
`startOffset`/`endOffset` in absolute seconds, SFX `anchorTime`, and music
`startTime`/`endTime` with `scope` (`"timeline"`|`"scene"`). Frames are
derived per deliverable later (half-open `[startFrame, endFrame)` spans,
cumulative rounding, profile frame rate used verbatim — 29.97 is never
treated as 30). Every factual text element maps to an approved claim;
qualifiers/disclosures get readable placements meeting reading-time floors.

## 6. Stage 5: Audio selection and rights

Automated module pipeline (library APIs, no folder browsing ever):

```js
import { loadVisualSkillsConfig } from "./VisualSkills/scripts/audio/config.mjs";
import { buildAudioInventory } from "./VisualSkills/scripts/audio/inventory.mjs";
import { buildAudioCatalog } from "./VisualSkills/scripts/audio/catalog.mjs";
import { evaluateAudioRights } from "./VisualSkills/scripts/audio/rights.mjs";
import { selectAudioAssets } from "./VisualSkills/scripts/audio/selection.mjs";
import { writeAudioCatalog } from "./VisualSkills/scripts/audio/write-catalog.mjs";
import { readFileSync } from "node:fs";

const config = loadVisualSkillsConfig(process.cwd());
const inventory = await buildAudioInventory(config);       // read-only; SHA-256 per file
const catalog = buildAudioCatalog(inventory);              // catalogSchemaVersion "1.0"
const policy = JSON.parse(readFileSync("./VisualSkills/config/audio-policy.json", "utf8")); // schema 1.9

const evaluated = evaluateAudioRights(catalog, policy, {
  requestedUses: ["commercial-advertising"],
  clientId: "acme",
  territories: ["GB"],
  platforms: ["instagram"],
  distributionChannels: ["paid-social"],
  distributionStartDate: "2026-12-10",
  attributionConfirmed: true,
  attributionText: "Music: …",
  rightsDeclarations: [ /* project-local declarations */ ]
});

const music = selectAudioAssets(evaluated, {
  requestedUse: "commercial-advertising", kind: "music", limit: 1, palette: "modern-technology"
});
const sfx = selectAudioAssets(evaluated, {
  requestedUse: "commercial-advertising", kind: "sfx", tags: ["interface"]
});
await writeAudioCatalog({ projectRoot: process.cwd(), requestedUses: ["commercial-advertising"], territories: ["GB"] });
```

Rules that matter: only `rightsStatus: "verified"` assets whose effective
`permittedUses` (exact intersection across covering declarations) and
per-production eligibility cover the requested use can be selected;
`selectionStatus: "candidate"` needs an explicit development override and
still requires `internal-testing`/`development-preview` permissions;
palette fit is creative guidance only. Every storyboard cue gets exactly
one outcome — `filled`, `silence-by-design`, or
`unfilled-no-eligible-asset`. Overlapping music cues are valid only as a
declared crossfade (`crossfade: true` on both cues, same asset). Supplied
voice recordings are manifested as production-supplied assets; generated
TTS does not exist in v1.

## 7. Stage 6: Assets and provenance

`prompts/06-asset-prompts.md` routes every storyboard asset requirement to
exactly one route — `supplied`, `repository-sample`, `generatable`, or
`designable` (`unavailable` is an honest gap). Supplied product/logo/brand
assets are used as supplied, never regenerated. Generated assets are
prompted provider-neutrally here and only become usable once the file
exists with completed provenance.

Provenance lives in `asset-provenance.json` (`schemaVersion: "1.0"`):
`assetId`, `kind`, `filePath` (relative to the manifest), `source`,
`licence`, `permittedUses`, `verificationEvidence[]` (with reviewer
attestations), `hash` (`sha256:<hex>`), `restrictions[]`, `sample`.
Restrictions are structured (`{type, operator, values, appliesToUses?}`)
and evaluated against the QA `productionContext`: territory allow-only
never lets individual codes authorise a `WORLDWIDE` context (and vice
versa `WORLDWIDE` allow passes any valid set); `manual-review`
restrictions are permanent blockers with no bypass. A user statement stays
a user declaration — it is never relabelled independent verification.
Generation or approval alone never clears rights.

## 8. Stage 7: Remotion implementation and preview

The handoff (`prompts/07-remotion-handoff.md`) assembles storyboard, sound
plan, asset pack, claims, and delivery profiles into one package naming the
composition per deliverable (dimensions/fps/total frames from the profile +
timeline group), caption track (`startMs`/`endMs` ints derived from frames),
placed assets, audio cues, and render commands — then delegates *all*
implementation to the installed official Remotion skills. Five ordered
phases: **1** implementation → **2** preview render → **3** preview
inspection/approval → **4** final render → **5** final QA (stage 8).

In the sample project the compositions are `SaaSCommercial9x16` and
`SaaSCommercial16x9`:

```bash
cd examples/sample-saas-ad
npm install
npm run studio        # Remotion Studio preview
npm run render:9x16   # npx remotion render SaaSCommercial9x16 out/9x16.mp4 --overwrite
npm run render:16x9   # npx remotion render SaaSCommercial16x9 out/16x9.mp4 --overwrite
npm run render        # both (node render.mjs)
```

### The Remotion Studio dashboard

Running `npm run dev` (which executes `remotion studio`) inside your
Remotion project directory starts the Studio server and prints output like:

```text
> remotion@1.0.0 dev
> remotion studio

Server ready - Local:   http://localhost:3000, Network: http://172.18.131.140:3000
Building...
[s] Open Studio
Built in 602ms
```

Open the **Local** URL (`http://localhost:3000`) in your browser (the
Network URL reaches the same preview from other devices on your LAN).
Remotion Studio is the interactive dashboard for your compositions: pick a
composition (e.g. `SaaSCommercial9x16` / `SaaSCommercial16x9` in the
sample), play and scrub through the timeline frame by frame, step through
individual frames, and inspect layouts, captions, and audio sync — this is
exactly the surface used for phase-3 preview inspection and approval
(§9). Pressing `s` in the terminal where `npm run dev` is running opens
Studio in your browser if you didn't navigate there yourself. Studio is a
preview/inspection tool owned by Remotion; the final render itself is
produced by the Remotion render command/skill in phase 4, then verified by
stage-8 QA — a good-looking Studio preview is **not** a QA pass.

## 9. Human inspection and approval

Manual steps (never automated away): preview inspection of timing, layout,
captions, and audio sync (phase 3 — required record, see §11); assisted-mode
approval gates; supplied-asset fidelity checks; legal review for regulated
claims. In autonomous mode the preview is still produced and its result
recorded; in assisted mode the workflow pauses (`awaiting-preview-approval`)
until the operator approves. No approval is ever recorded before it happens.

## 10. Final rendering

Phase 4 renders each deliverable composition at its profile dimensions,
frame rate, and total frames from already-resolved local assets — no
searching, selecting, or generating during render. Development-only assets
and sample claims must never enter a final render.

## 11. Stage 8: Production QA

Create a QA config (paths resolve relative to the **config file's**
directory) and run the runner:

```json
{
  "videoPath": "out/9x16.mp4",
  "deliveryProfileId": "social-vertical-1080p",
  "expectedDurationSeconds": 30,
  "durationToleranceSeconds": 0.5,
  "productionSpecPath": "src/production-spec.json",
  "audioCataloguePath": "src/audio-catalog.json",
  "visualProvenancePath": "src/asset-provenance.json",
  "requiredPermittedUses": ["commercial-advertising", "paid-social-advertising"],
  "allowedSelectionStatuses": ["approved"],
  "deliveryMode": "preview",
  "developmentOverride": false,
  "productionContext": { "territories": ["GB"], "platforms": ["instagram"] },
  "claimRegistryPath": "src/claim-registry.json",
  "storyboardPath": "src/storyboard.json",
  "allowSampleClaims": true,
  "requireSampleProjectConfirmation": true,
  "trustedSampleRegistryPath": "src/claim-registry.json",
  "renderedSyncEvidence": null
}
```

```bash
node scripts/qa/index.mjs <qa-config.json>     # exit 0 only if every validator passes
```

Validators (each also runnable standalone — see `--help`-style Usage lines
in their sources):

- `validate-production.mjs` — ffprobe/ffmpeg measurements vs profile
  (resolution, fps within 0.01, codecs, container, duration, loudness
  within profile tolerance, true peak ≤ limit; **LRA is informational only**).
- `validate-rights.mjs` — audio eligibility + visual provenance (permitted
  uses, reviewed evidence, file existence, restriction evaluation,
  sample/dev-only gating by `deliveryMode`).
- `validate-claims.mjs` — registry/evidence verification, local SHA-256
  checks, mandatory sample identity. The runner additionally forces sample
  claims off in final mode regardless of config.
- `validate-sync.mjs` — storyboard/spec structure: percentage coverage,
  caption/SFX/music bounds, music-overlap/crossfade, asset references —
  plus the `renderedSync` check below.

**Rendered-sync evidence** (operator attestation — it proves form and
hash-binding, not that an inspection occurred; there is no automated A/V
sync detection):

```json
{
  "outcome": "passed",
  "inspector": "qa-operator",
  "inspectedAt": "2026-12-10T10:00:00Z",
  "renderSha256": "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa",
  "inspectionScope": "full-render",
  "evidenceReference": "qa/inspection-001"
}
```

`inspectedAt` must be a full ISO 8601 datetime with mandatory timezone
(real calendar/time validity enforced). In **final mode** the render's
SHA-256 is mandatory and must match the evidence; missing/mismatched hash,
`outcome: "failed"`, or `inspectionScope: "partial"` fails QA. In preview
mode it warns (`manual-required`) instead.

## 12. Reading QA reports and resolving failures

The runner prints one JSON object: `passed`, and per-validator results with
checks, errors, and warnings. Read it as:

- **production errors** — measured values outside the profile (fix audio
  mastering/layout and re-render; never lower the profile to pass).
- **rights errors** — missing uses, ineligibility, restrictions, missing
  files; fix declarations/context or replace the asset (stage 5/6 owner).
- **claims errors** — unverified wording, hash mismatch, sample misuse;
  return to stage 2, never reword-and-hope.
- **sync errors** — timing/coverage/overlap/reference problems; return to
  stage 4/7. Errors are never counted twice (e.g. scene gaps surface once).
- **`renderedSync: manual-required`** in preview = inspection still owed;
  in final = blocking until a valid evidence record exists.

Fix → re-render (new file, new hash) → re-run **all** QA on the new render.
Never reuse measurements from a previous render, and never edit a failed
report into a pass — issue a corrected run/report instead.

## 13. Stage 9: Final report and delivery

`prompts/09-final-report.md` assembles the truthful delivery account:
deliverables with paths/hashes, QA dispositions copied exactly from stage
8, measured values only as measured, claims used/refused, assets with
verification basis (user declarations labelled as such), publication
obligations (attribution, disclosures, territory/platform/term limits),
unresolved items, and next actions with owners. `delivered` requires QA
`passed`/`passed-with-minor-findings` with final approval; anything else is
`not-delivered` with the blockers listed. Reports are versioned and
append-only (`reportVersion` increments; earlier versions retained).

## 14. Sample project walkthrough

```bash
cd examples/sample-saas-ad
npm install
npm run render:9x16 && npm run render:16x9     # or: npm run render
node ../../scripts/qa/index.mjs qa-config.json        # 9:16, preview mode
node ../../scripts/qa/index.mjs qa-config-16x9.json   # 16:9, preview mode
# also works from the repository root:
node scripts/qa/index.mjs examples/sample-saas-ad/qa-config.json
```

Expected preview result today: rights ✔, claims ✔ (trusted sample identity
via `trustedSampleRegistryPath`), sync ✔ (`renderedSync: manual-required`
warning; declared music crossfade at 28.5 s), production ✘ only on
loudness/true-peak because the bundled WAVs are silent placeholders
(all nine identical, `mean_volume −91 dB`). In final mode the same configs
additionally fail claims (sample claims forced off), visual sample assets,
and `renderedSync` — by design.

## 15. CLI production pipeline (Phases 1–4.1)

The deterministic CLI implements the production pipeline
`IntakeBrief → Claims → MediaIndex → AudioAnalysis → Genre → EditorialPlan`.
Run `node scripts/cli/index.mjs --help` (and `<subcommand> --help`) for the
authoritative flags. A minimal end-to-end sequence:

```bash
VS="node scripts/cli/index.mjs --project-root=$PWD"
$VS init
$VS brief create --input=brief-input.json --brief-path=intake.json
$VS claims create --input=claims-input.json --register-path=claims-register.json
$VS analyze probe --input=probe-input.json --output=media-index.json   # paths are project-relative
$VS analyze scenes --media-index=media-index.json --output=media-index.json
$VS analyze audio --media-index=media-index.json --asset-id=src-01 --output=audio-analysis.json
$VS genre list   # all 35 genres implemented (Phase 8)
$VS genre validate --strict   # completeness-verified registry
$VS editorial create --brief=intake.json --claims=claims-register.json \
  --media-index=media-index.json --audio-analysis=audio-analysis.json \
  --genre-id=commercial/app-saas --plan-path=editorial-plan.json
$VS editorial resolve --plan-path=editorial-plan.json \
  --media-index=media-index.json --audio-analysis=audio-analysis.json
$VS genre recommend --genre-id=commercial/app-saas --plan-path=editorial-plan.json
$VS qa run --plan-path=editorial-plan.json --media-index=media-index.json \
  --audio-analysis=audio-analysis.json --brief=intake.json \
  --claims=claims-register.json --output=qa-report.json   # exits 1 while blocked
$VS manifest resolve --artifact=editorial-plan:main
$VS inspect run --render=render.mp4 --plan-path=editorial-plan.json \
  --media-index=media-index.json --audio-analysis=audio-analysis.json \
  --output=render-inspection.json
$VS revision plan --inspection=render-inspection.json --feedback=feedback.json
$VS revision check --request=revision-request.json
```

Rules that matter:

- **Genre is mandatory in artifact mode** (`--genre-id`, registered taxonomy
  IDs only). The genre drives narrative beats, technique assignment, pacing
  caps, transitions, motion identity and CTA treatment; the plan records a
  `genreApplication` trace. Unknown/mismatched genres fail closed.
- **Every input is validated with its production validator** (IntakeBrief
  1.0, ClaimsRegister 1.0, MediaIndex, AudioAnalysis) before assembly, the
  audio analysis must belong to a MediaIndex asset (assetId + SHA-256), and
  the assembled plan must pass full cross-validation before it is written.
- **Duration** comes from `--duration-seconds` or the brief's stated
  `production.requestedDurationSeconds`, and must fit the genre range.
  **Aspect** comes from the brief deliverables/`production.aspects`.
- **Rights snapshots are honest:** probe sources carry no rights
  evaluation, so assembled plans report `RIGHTS_BLOCKED` until rights QA
  runs with provenance. Plans never claim `ready` on unknown rights.
- **Rights need provenance, not booleans:** `rights.eligible:true` in a
  MediaIndex is a self-declaration and blocks on its own. Readiness requires
  an `asset-provenance.json` record per source with licence, covering
  permitted uses, the original file hash (QA recomputes it from bytes), and
  reviewed evidence naming a reviewer. Unknown remains blocked; VisualSkills
  cannot cryptographically verify licences — reviewer attestation is the
  trust anchor, documented as such.
- **Hashes are recomputed, reports are fingerprinted:** QA streams each
  source file and compares digests (containment-checked, symlink escapes
  rejected); agreeing JSON files alone prove nothing. MediaIndex identity
  is re-derived from its sources with the probe's algorithm. Every report
  (schema 1.1) binds SHA-256 fingerprints of its inputs **including every
  referenced media file's bytes** — run `qa freshness
  --report=qa-report.json` after any change (exit 1 = stale, media bytes
  included). Duplicate source registrations block. Expiry-bearing rights
  need a brief production date to evaluate against, else they block.
  `editorial resolve` runs the same QA: a ready-asserting plan only
  registers when QA recomputes ready; registration alone is never approval.
- **Execution profiles are honest about hardware:** `hardware detect`
  reports what is present; `hardware verify` only marks a backend verified
  after a real tiny encode/decode succeeds on this host (a listed encoder
  or a detected GPU alone proves nothing — e.g. `vdpau` here is detected
  but fails verification). `auto` records its fallback; `gpu` fails
  instead of pretending. CPU-only machines are fully supported.
- **Inspection is honest about its detectors:** `inspect run` reports only
  what ffmpeg/ffprobe can measure (technical metadata, black/freeze/silence
  segments, sampled flicker, cut boundaries vs the plan, beat anchors,
  contact-sheet identity when sheets exist). Safe-area/text/composition
  checks appear as explicitly unevaluated — never as passes. Revision items
  name the owning stage (editorial/audio/visual/motion/technical) and a
  verification method; error items must be verified, never accepted-risk.
  Inspection and revision planning never modify the render or the plan.
- **QA recomputes, never trusts:** `qa run` (Phase 5) re-derives readiness
  from the artefacts themselves — genre taxonomy/trace accuracy, source
  ranges, audio anchors, claims status, rights evidence, coverage, manifest
  registration. A hand-written `ready` status, fabricated coverage flag, or
  unregistered genre in a JSON-input plan is a blocking finding, not a pass.
  Exit 1 iff readiness is `blocked`; the report is still printed/written.
- Briefs/claims register in the manifest as `brief:<file-stem>` /
  `claims-register:<file-stem>`; probe/scenes share `media-index:main`;
  audio registers as `audio-analysis:<assetId>`; plans as
  `editorial-plan:main`.

## 16. Troubleshooting

- **`schemaVersion … is not supported`** — the document's version isn't in
  the consumer's supported set (audio policy `1.9`; contracts `1.0`;
  catalogue `catalogSchemaVersion 1.0`). Align the document or the consumer;
  do not bump versions gratuitously (see `AGENTS.md` §14).
- **`… file not found` from QA** — QA config paths are relative to the
  config file, not your cwd.
- **Empty audio selection** — no declaration covers the requested use.
  Add/correct project-local rights declarations and the production context;
  do not widen statuses to force a result.
- **`input_i is non-finite: -inf`** — silent audio (placeholder or missing
  bed); supply mastered audio and re-render.
- **Final QA fails on `renderedSync`** — complete a full-render manual
  inspection and supply `renderedSyncEvidence` with the render's SHA-256.
- **Inventory fails closed (`PLATFORM_UNSAFE`)** — platform lacks
  `O_NOFOLLOW` (e.g. Windows); run inventory on Linux/macOS.
- **Sample claims rejected** — identity needs exact sample `projectId`
  **and** the trusted registry path (canonical `realpath` match); in-band
  strings alone never verify. Final mode always rejects sample claims.
