# Using the Nine Prompts

How to run VisualSkills' nine-stage prompt workflow — via the Agent Skill
(recommended) or stage by stage. For binding rules see
[`AGENTS.md`](../AGENTS.md); for the orchestrator see
[`.agents/skills/visualskills/SKILL.md`](../.agents/skills/visualskills/SKILL.md);
for the full end-to-end walkthrough see the [Usage Guide](USAGE.md).

## Contents

- [What the prompts are](#what-the-prompts-are)
- [Option A — via the VisualSkills skill (recommended)](#option-a--via-the-visualskills-skill-recommended)
- [Option B — stage by stage, manually](#option-b--stage-by-stage-manually)
- [The nine stages](#the-nine-stages)
- [Gates, modes, and outputs](#gates-modes-and-outputs)

## What the prompts are

The prompts in [`prompts/`](../prompts/) are **stage templates for an AI
agent**, not CLIs — there is no `node prompts/…` command. Each file
(`01-intake.md` … `09-final-report.md`) tells the agent its role, required
inputs, workflow, status rules, and exact output format:

- **Part A** — one fenced JSON document (the stage's structured output).
- **Part B** — a short human-readable summary (word-limited per prompt).

Every downstream prompt consumes the *actual* Part A output of its upstream
stages (named in each prompt's *Required inputs* / *Handoff* sections).
Prompt outputs are planning documents: the deterministic QA validators
consume the materialised artefacts (`claim-registry.json`,
`storyboard.json`, `production-spec.json`, audio catalogue, asset
provenance), which stage 7's handoff produces from them.

## Option A — via the VisualSkills skill (recommended)

Point your agent at
[`.agents/skills/visualskills/SKILL.md`](../.agents/skills/visualskills/SKILL.md)
(e.g. “Use the VisualSkills skill to make a 30-second ad for…”) and let it
orchestrate all nine stages.

- **Autonomous** (default): runs intake → claims → creative → storyboard →
  audio → assets → handoff → preview → QA → final report without pausing.
- **Assisted**: pauses for your approval after the concept, storyboard, and
  Studio preview, and before the final render.

Either way, supply or point to: your brief/request, product and brand
assets, any evidence documents for claims, any supplied voice recordings,
and your project config (`visualskills.config.json` — see
[Usage Guide §3](USAGE.md#3-create-a-project)).

## Option B — stage by stage, manually

Give your agent one prompt file at a time, together with the previous
stage's output:

1. Start with `prompts/01-intake.md` plus your brief materials. It returns
   an `IntakeBrief` (Part A JSON + Part B summary).
2. Feed that output into `prompts/02-research-and-claims.md` (plus any
   evidence documents) to get the `ClaimsRegister`, then
   `03-creative-direction.md`, `04-storyboard.md`, `05-audio-direction.md`,
   `06-asset-prompts.md`, `07-remotion-handoff.md`,
   `08-quality-assurance.md`, and `09-final-report.md` in order — each
   prompt's *Required inputs* section names exactly which upstream outputs
   it consumes.
3. Respect the gates (below): a `blocked` stage does not proceed
   downstream, and only `ready` / `ready-with-reservations` outputs move
   on. In assisted mode, stop where the prompt says `awaiting-approval`
   and resume once approved.

## The nine stages

| # | Prompt | Produces | Reads (upstream) |
| --- | --- | --- | --- |
| 1 | `01-intake.md` | `IntakeBrief` | brief/request, supplied assets |
| 2 | `02-research-and-claims.md` | `ClaimsRegister` | IntakeBrief claim candidates, evidence documents |
| 3 | `03-creative-direction.md` | `CreativeDirection` | IntakeBrief, ClaimsRegister |
| 4 | `04-storyboard.md` | `Storyboard` | CreativeDirection, ClaimsRegister, IntakeBrief |
| 5 | `05-audio-direction.md` | `SoundPlan` | Storyboard cue points, audio policy + catalogue pipeline |
| 6 | `06-asset-prompts.md` | `AssetPromptPack` | Storyboard asset requirements, supplied assets |
| 7 | `07-remotion-handoff.md` | `RemotionHandoff` | Storyboard, SoundPlan, AssetPromptPack, ClaimsRegister, delivery profiles |
| 8 | `08-quality-assurance.md` | `QualityAssuranceReport` | RemotionHandoff, actual render files, all upstream records |
| 9 | `09-final-report.md` | `FinalReport` | QA report + every upstream stage output |

## Gates, modes, and outputs

- **Blocked is a correct result.** A stage that cannot proceed honestly
  (missing evidence, unavailable asset, unapprovable claim) reports
  `blocked` with its reasons — and the workflow stops there.
- **`ready` requires no unresolved blocking issues.** `ready-with-reservations`
  permits only recorded non-blocking assumptions/open questions.
- **Approval is never invented.** Assisted-mode pauses
  (`awaiting-approval`, `awaiting-preview-approval`, `awaiting-generation`
  where applicable) stop the workflow until a human actually approves or
  supplies the missing asset/evidence.
- **Schema versions in prompt outputs default to `1.0`** and are never
  incremented for content-only edits (see `AGENTS.md` §14). Preserve
  legitimate existing versions of unrelated contracts (e.g. the audio
  policy at `1.9`).
- **Implementation stays delegated:** prompts describe *what* to build and
  *when*; the official Remotion Agent Skills own all Remotion code,
  animation, captions rendering, and rendering commands.
