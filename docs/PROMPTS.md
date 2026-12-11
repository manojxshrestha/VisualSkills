# Using the Nine Prompts

How to run VisualSkills' nine-stage prompt workflow — via the Agent Skill
(recommended) or stage by stage. For binding rules see
[`AGENTS.md`](../AGENTS.md); for the orchestrator see
[`.agents/skills/visualskills/SKILL.md`](../.agents/skills/visualskills/SKILL.md);
for the full end-to-end walkthrough see the [Usage Guide](USAGE.md).

## Contents

- [What are the 9 prompts?](#what-are-the-9-prompts)
- [Why nine stages instead of one big prompt?](#why-nine-stages-instead-of-one-big-prompt)
- [Easiest way: let the skill run all 9 stages](#easiest-way-let-the-skill-run-all-9-stages)
- [Do it yourself, stage by stage](#do-it-yourself-stage-by-stage)
- [Copy-paste examples](#copy-paste-examples)
- [How to run a single prompt](#how-to-run-a-single-prompt)
- [Prompts or CLI commands — when to use which](#prompts-or-cli-commands--when-to-use-which)
- [Example: stages 1–2 from start to finish](#example-stages-12-from-start-to-finish)
- [The 9 stages at a glance](#the-9-stages-at-a-glance)
- [Rules to know: stop signs, approvals, and outputs](#rules-to-know-stop-signs-approvals-and-outputs)

## What are the 9 prompts?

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

## Why nine stages instead of one big prompt?

One big prompt ("make me an ad about X") forces the agent to invent,
decide, and execute all at once — and errors hide inside the result:
made-up numbers, unlicensed music, shots nobody planned. Splitting the
work into nine stages gives **every decision its own checkable output**
before money (render time, revisions, legal risk) is spent on it:

| Stage | Why it exists separately | Failure it prevents |
| --- | --- | --- |
| 1 Intake | Pins down what the video is for, who it is for, and what must be in it — before any creative work | Building a polished video about the wrong product, audience, or offer |
| 2 Claims | Separates *"what we want to say"* from *"what we can prove"* and records evidence for each claim | Invented statistics, unprovable superlatives, ads that can't legally run |
| 3 Creative direction | Chooses **one** executable concept within the verified claims | Pretty-but-directionless video; copy that promises what claims can't support |
| 4 Storyboard | Plans every scene, shot, text line and second **on paper first** | Expensive re-renders, text covering faces, claims appearing before their proof |
| 5 Audio direction | Selects music/SFX through the rights pipeline and maps them to cue points | Unlicensed music, dialogue buried under the bed, takedowns after publish |
| 6 Asset prompts | Every needed asset is classified (supplied / generated / designed) with provenance | Discovering a missing logo, wrong product shot, or unexpected cost at render time |
| 7 Remotion handoff | One unambiguous package for the Remotion skills to implement | Implementation drift — the built video quietly differing from the approved plan |
| 8 Quality assurance | Compares the **actual render** against the plan, claims, rights, and delivery targets | Shipping black frames, wrong duration, clipped audio, or unapproved claims |
| 9 Final report | One truthful account of what was made, verified, measured, and left unresolved | Overstating what was checked; losing track of assumptions and open issues |

Three rules make the split pay off:

- **Cheap to fail early, expensive to fail late.** A wrong brief costs a
  rewrite of one JSON file; a wrong storyboard discovered after rendering
  costs a re-render. Each stage's `blocked` result stops the pipeline
  while fixing it is still cheap.
- **Every output is a contract.** Downstream stages trust upstream Part A
  JSON instead of re-deciding it — so a claim verified in stage 2 is never
  silently reworded in stage 4, and a shot planned in stage 4 is what
  stage 8 checks the render against.
- **Judgement and proof stay separate.** Prompts do the judging (concept,
  evidence assessment, planning); the CLI does the proving (validation,
  hashes, loudness, readiness). Neither pretends to do the other's job —
  see [Prompts or CLI commands](#prompts-or-cli-commands--when-to-use-which).

## Easiest way: let the skill run all 9 stages

> **You do not need to give the AI the nine prompt files.** With the skill
> loaded, OpenCode reads `prompts/01-…09-*.md` itself, stage by stage —
> you only write one request message (below). If VisualSkills is cloned
> *outside* your project (so OpenCode cannot auto-discover the skill),
> name the skill path once in that first message, e.g.
> `Use the VisualSkills skill at ~/VisualSkills/.agents/skills/visualskills/SKILL.md …`.
> Manually pasting prompts (next section) is only for stage-by-stage control.

The skill (`.agents/skills/visualskills/SKILL.md`) is a set of instructions
that tells your AI agent how to run the whole workflow by itself: it reads
each of the nine prompt files in order, produces that stage's output, saves
it as a project file, validates it with the CLI where one exists, and only
then moves to the next stage. You write **one message**; the agent does the
sequencing, the file handling, and the stage-to-stage handoffs.

### Before you start (one-time checklist)

1. Open your AI coding agent (e.g. OpenCode or Claude Code) **inside your
   Remotion project directory** — that directory is where outputs are written.
2. Make VisualSkills available to the agent: install/load the `visualskills`
   skill, or keep this repository cloned alongside/next to the project so the
   agent can read `prompts/`, `profiles/`, and `scripts/` by path.
3. Copy the example config and fill in your project id/seed:
   `cp visualskills.config.example.json visualskills.config.json`
   (see [Usage Guide §3](USAGE.md#3-create-a-project)).
4. Put your inputs somewhere the agent can find them:
   - your **brief/request** — plain text is enough ("30-second vertical ad
     for our invoicing app, aimed at freelancers, CTA is start-free-trial"),
   - **product/brand assets** — a folder path (logo, product footage, screenshots),
   - **evidence documents** for any claim you want on screen (pricing page,
     study, certification…) — claims without evidence will be reported
     unusable, never invented,
   - **voice recordings** if you are supplying voice-over (optional; generated
     text-to-speech is not used).

### Step by step

1. Send **one message** naming the skill and describing the video, e.g.:

   ```text
   Use the VisualSkills skill to make a 30-second vertical (9:16) ad for my
   invoicing app. Brief: freelancers hate chasing late payments; our app
   automates reminders and gets them paid 2× faster. CTA: start free trial.
   Product assets are in ./product-assets, claim evidence in ./evidence.
   ```

2. The agent works through the stages in order and saves each stage's
   artefact into your project (`intake.json`, `claims-register.json`,
   storyboard/sound-plan files, the Remotion project, QA/inspection reports).
   You can watch progress in the chat and in the files it creates.
3. **Autonomous mode (default):** it does not pause between stages. It only
   stops early if a stage returns `blocked` (e.g. a claim has no evidence,
   a required asset is missing) — then it tells you exactly what is missing.
   Supply it and reply `continue`.
4. **Assisted mode:** it pauses for your approval at four points — after the
   creative concept, after the storyboard, after the Studio preview, and
   before the final render. Reply naturally, for example:
   - `Approved, continue.` — proceed to the next stage;
   - `Change the hook to the late-night-office idea, keep everything else.`
     — it revises that stage and re-presents it;
   - `Blocked — here is the missing evidence: <file/text>.` — it re-runs the
     blocked stage with your input.
5. When it finishes, read the final report (stage 9): what was made, which
   claims were verified, which rights were used, and anything left
   unresolved. Rendered files, `qa-report.json`, and `render-inspection.json`
   are in your project — registration in `production-manifest.json` does not
   by itself mean "ready"; `qa run`'s readiness verdict does.

## Do it yourself, stage by stage

You become the orchestrator: you run **one prompt at a time**, save each
output, and hand it to the next stage yourself. Slower, but you see and
control every intermediate result. Use the same agent chat for all stages
so it keeps context, and always pass the previous stage's **Part A JSON**
verbatim — later prompts consume the JSON, not your summaries of it.

### The loop (repeat for every stage)

1. Open the stage's prompt file (e.g. `prompts/04-storyboard.md`).
2. Tell the agent: `Follow prompts/04-storyboard.md exactly.` plus the
   inputs its *Required inputs* section names (previous Part A files and/or
   your source materials).
3. Ask for the standard format: **Part A** (one fenced JSON document) and
   **Part B** (short human summary).
4. Save Part A **verbatim** to the artefact filename in the table below.
5. If a CLI check exists for that artefact, run it before continuing
   (e.g. `brief validate`, `claims validate`, `editorial create`,
   `qa run`, `inspect run`). If the stage returns `blocked`, stop, supply
   what it names, and re-run **that stage only** — never edit its JSON by
   hand to force it through.

### Stage-by-stage map

| Stage | Open this prompt | Give the agent | Save output as | Then check with |
| --- | --- | --- | --- | --- |
| 1 Intake | `prompts/01-intake.md` | Your brief text/materials | `intake.json` | `brief validate --brief-path=intake.json` |
| 2 Claims | `prompts/02-research-and-claims.md` | `intake.json` + evidence documents | `claims-register.json` | `claims validate --register-path=claims-register.json` |
| 3 Creative | `prompts/03-creative-direction.md` | `intake.json` + `claims-register.json` (pick a genre with `genre list`) | creative direction record | — (agent judgement stage) |
| 4 Storyboard | `prompts/04-storyboard.md` | Stage 3 output + brief + claims | storyboard artefact | `analyze probe/scenes/audio` supply real media facts |
| 5 Audio | `prompts/05-audio-direction.md` | Storyboard cue points + creative audio intent | sound plan artefact | catalogue/rights QA reports unverified rights as blocking |
| 6 Assets | `prompts/06-asset-prompts.md` | Storyboard asset requirements + your asset folders | asset prompt pack | provenance records per asset |
| 7 Handoff | `prompts/07-remotion-handoff.md` | Storyboard + sound plan + asset pack + claims + delivery profiles | Remotion implementation (via official Remotion skills) | Studio preview |
| 8 QA | `prompts/08-quality-assurance.md` | Handoff + rendered files + all upstream records | `qa-report.json` / inspection reports | `qa run …`, `inspect run …`, `revision check …` |
| 9 Report | `prompts/09-final-report.md` | QA + inspection results + every upstream output | final report | — (synthesis only; never upgrades a result) |

Tips: one stage per message (never paste two prompt files together outside
the skill); if the agent mixes stages, restart that stage alone; after
stage 7, render in Remotion Studio (`npm run dev`) before stage 8.

## Copy-paste examples

You need an AI coding agent (e.g. OpenCode or Claude Code) opened in your
Remotion project directory, with this VisualSkills repository available
(loaded as a skill or by path). Then:

**Whole workflow via the skill (recommended):**

```text
Use the VisualSkills skill to make a 30-second vertical ad for my app.
Product assets are in ./product-assets, evidence in ./docs/claims-evidence.
```

**Assisted mode (you approve at each gate):**

```text
Use the VisualSkills skill in assisted mode to make a 30-second SaaS ad.
Pause after the concept, the storyboard, and the Studio preview.
```

**One stage only (manual):**

```text
Follow prompts/01-intake.md exactly. Here is my brief: <paste or attach it>.
Output Part A as JSON I can save to intake.json.
```

The agent executes the prompt literally: it does not improvise beyond the
stage role, it records assumptions instead of inventing facts, and it stops
at `blocked`/`awaiting-approval` instead of guessing.

## How to run a single prompt

1. Open your agent in the project root. Give it **one** prompt file at a
   time — never several stages in one message unless you use the skill.
2. Paste (or reference) that prompt file's full contents, plus every input
   its *Required inputs* section names (previous stages' Part A JSON and/or
   your source materials: brief text, evidence docs, asset folders).
3. Ask for the output in the prompt's own format: **Part A** (one fenced
   JSON document) and **Part B** (short human summary).
4. Save Part A verbatim to the artefact filename (`intake.json`,
   `claims-register.json`, …) — downstream stages and validators consume
   the JSON, not the prose.
5. Where a deterministic CLI stage exists, validate the saved file before
   continuing (next section). A prompt that returns `blocked` is a correct
   result: supply the missing evidence/asset it names, then re-run that
   stage — do not edit its output by hand to force `ready`.

## Prompts or CLI commands — when to use which

Since Phases 1–8, much of the pipeline also exists as deterministic CLI
commands. The prompts remain the *agent-executed* creative/judgement stages;
the CLI is the *machine-checked* execution of the same contracts:

| Stage | Prompt | Deterministic CLI equivalent / support |
| --- | --- | --- |
| 1 Intake | `01-intake.md` | `brief create` / `brief validate` (validates+saves the IntakeBrief the prompt produces) |
| 2 Claims | `02-research-and-claims.md` | `claims create` / `claims validate` / `claims resolve` |
| 3 Creative direction | `03-creative-direction.md` | Genre profiles (`genre list/show/resolve`) inform it; `editorial create` consumes the chosen genre |
| 4 Storyboard | `04-storyboard.md` | `analyze probe/scenes/audio` supply real media facts; `editorial create` assembles the EditorialPlan (production-pipeline storyboard equivalent) |
| 5 Audio direction | `05-audio-direction.md` | Audio catalogue/rights/selection modules + QA rights checks |
| 6 Asset prompts | `06-asset-prompts.md` | Prompt-only (provider-neutral generation specs; no CLI generation by design) |
| 7 Remotion handoff | `07-remotion-handoff.md` | Official Remotion Agent Skills execute it; `hardware profile` reports verified encode backends |
| 8 Quality assurance | `08-quality-assurance.md` | `qa run` (production QA, schema 1.1), legacy `scripts/qa/index.mjs` (prompt artefacts), `inspect run/validate` (render inspection) |
| 9 Final report | `09-final-report.md` | Prompt-only synthesis over QA + inspection records; `revision check` verifies revision completion |

Rule of thumb: **use the skill/prompts for judgement** (creative concept,
claim assessment, storyboard, sound/asset plans, final reporting) and
**the CLI for anything that must be measured, validated, hashed, or
registered** (brief/claims validation, media/audio analysis, editorial
assembly, genre resolution, QA, inspection, revision tracking). Never
hand-edit a Part A artefact to make a CLI validator pass — fix the
upstream stage output instead.

## Example: stages 1–2 from start to finish

```text
→ Follow prompts/01-intake.md. Brief: "30s vertical ad for our invoicing app…"
← Part A IntakeBrief JSON (status: complete-with-assumptions) + Part B summary
→ save intake.json; run: brief validate --brief-path=intake.json   (CLI)
→ Follow prompts/02-research-and-claims.md using intake.json + ./evidence/
← Part A ClaimsRegister (2 verified, 1 unsubstantiated→not-usable) + summary
→ save claims-register.json; run: claims validate …                (CLI)
→ Follow prompts/03-creative-direction.md with both files …
… stages continue in order; at QA the agent runs the CLI validators
  (qa run / inspect run) instead of asserting quality from impressions.
```

## The 9 stages at a glance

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

## Rules to know: stop signs, approvals, and outputs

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
  animation, captions rendering, and rendering commands. For community
  examples and additional Remotion prompts built with coding agents, see
  Remotion's [Prompt Showcase](https://www.remotion.dev/prompts).
