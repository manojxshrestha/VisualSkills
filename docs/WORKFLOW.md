# How VisualSkills Works — Step-by-Step Workflow

A detailed walkthrough of the VisualSkills production pipeline: what happens
at each of the nine stages, what goes in, what comes out, what is automated,
what needs a human, and how the deterministic code modules fit in.

For setup commands see the [Usage Guide](USAGE.md); for running the prompts
see [Using the Nine Prompts](PROMPTS.md) (link below). Binding rules live in
[`AGENTS.md`](../AGENTS.md); the orchestrator is
[`.agents/skills/visualskills/SKILL.md`](../.agents/skills/visualskills/SKILL.md).

## Contents

- [Start here: install, run, and give your first prompt](#start-here-install-run-and-give-your-first-prompt)
- [How to give prompts (copy-paste guide)](#how-to-give-prompts-copy-paste-guide)
- [System at a glance](#system-at-a-glance)
- [The nine stages, in plain words](#the-nine-stages-in-plain-words)
- [If something goes wrong](#if-something-goes-wrong)

## Start here: install, run, and give your first prompt

The whole system works like this in plain words:

> You install two free tools (**Remotion** — makes the video, **OpenCode** —
> the AI assistant you talk to). You open the AI assistant inside your
> video project and give it **one simple instruction** ("Use the
> VisualSkills skill to make a 30-second ad for my app"). The assistant
> then asks you a few questions, plans everything step by step, builds the
> video, shows you a preview, and checks it automatically before handing
> you the finished files.

### Step-by-step: install and run (copy-paste, in order)

**1. Install VisualSkills** (open any terminal):

```bash
git clone https://github.com/manojxshrestha/VisualSkills.git
cd VisualSkills
```

**2. Create your video project with Remotion** (use any name you like
instead of `my-video`; Remotion's own guide is
<https://www.remotion.dev/docs>):

```bash
npx create-video@latest --yes --blank my-video
cd my-video
npx remotion skills add
```

**3. (Optional) Get the ready-made sounds library.** Either clone mine
into your project folder…

```bash
git clone https://github.com/manojxshrestha/audio-library
```

…or skip this and use your own music/sounds later — VisualSkills will
simply plan around what you have (silence is allowed).

**4. Start the preview dashboard.** Inside your project folder:

```bash
npm run dev
```

This prints `Server ready - Local: http://localhost:3000 …`. Open that
address in your browser — that's the **Remotion Studio dashboard**, where
you can watch your video, scrub through it frame by frame, and check how
it looks. Leave this terminal running. (Pressing `s` in that terminal
also opens Studio.)

**5. Install OpenCode in a second terminal**, then open it inside your
project folder:

```bash
curl -fsSL https://opencode.ai/v2/install | bash
source ~/.bashrc
cd my-video        # your project folder from step 2
opencode
```

Pick the best AI model available to you in OpenCode, then give it the
prompt from the next section. That's it — from here on, you mostly talk
to the assistant in plain English and press approve when it shows you
something.

### What happens next, in plain words

1. The assistant asks what your video is for, who it's for, how long, and
   what it should say. Answer briefly — "I don't know" is a valid answer.
2. It plans the idea, writes the storyboard (scene by scene), picks music
   and sound effects it is actually allowed to use, and prepares pictures.
3. It builds the video in Remotion and shows it to you in Studio
   (`http://localhost:3000`). Watch it. Say what's wrong in plain words
   ("the text is too fast", "wrong logo") or approve it.
4. It renders the final video files and runs automatic checks (right
   size? loudness OK? claims backed by evidence? sounds licensed?).
5. You get a short final report: what was made, where the files are, and
   anything still needing your attention.

## How to give prompts (copy-paste guide)

There are **nine prompts** — one per stage — but you normally give only
**one** instruction (the first row below) and the assistant runs the rest
in order. Give prompts **one at a time, in order**; never give stage 5
before stage 2 has finished, because each stage needs the previous
stage's output. If a stage reports it is *blocked* (missing information),
answer its questions / supply the missing item, then repeat that same
stage's prompt.

| When | Copy-paste prompt (edit the `<…>` parts) | What you get back |
| --- | --- | --- |
| **Start (only prompt most people need)** | `Use the VisualSkills skill in .agents/skills/visualskills/SKILL.md to make a <30-second> ad for <my product>, for <my audience>, in <9:16 and 16:9>. My assets are in <folder>. Ask me anything you need.` | The assistant runs all nine stages; in assisted mode it pauses for your approval (below) |
| Stage 1 — Intake | `Run prompts/01-intake.md. My request: <…>. Duration: <…>. Aspects: <…>.` | A structured brief; questions if anything is missing |
| Stage 2 — Claims | `Run prompts/02-research-and-claims.md using the IntakeBrief from stage 1. Evidence I can supply: <…>.` | Which claims may appear on screen, exactly worded — and which are refused |
| Stage 3 — Creative direction | `Run prompts/03-creative-direction.md using the IntakeBrief and ClaimsRegister.` | One recommended concept (in assisted mode: approve it before continuing) |
| Stage 4 — Storyboard | `Run prompts/04-storyboard.md using the approved CreativeDirection and ClaimsRegister.` | Scene-by-scene timed plan for every aspect ratio |
| Stage 5 — Audio | `Run prompts/05-audio-direction.md using the Storyboard. Music wanted: <yes/no>, mood: <…>.` | Music/SFX picks that passed licence checks, or deliberate silence |
| Stage 6 — Assets | `Run prompts/06-asset-prompts.md using the Storyboard. Supplied assets are in <folder>.` | Picture plan + provenance for every visual |
| Stage 7 — Build & preview | `Run prompts/07-remotion-handoff.md, then implement with the Remotion skills and render a preview.` | Preview in Studio at `http://localhost:3000` — watch it and say approve / what to fix |
| Stage 8 — QA | `Run prompts/08-quality-assurance.md on the final render.` (or the QA command in [Usage Guide §11](USAGE.md#11-stage-8-production-qa)) | Automatic check results with any failures explained |
| Stage 9 — Report | `Run prompts/09-final-report.md using the QA report.` | Final delivery summary: files, checks, anything still open |

**Approval words you will use:** when the assistant shows you the concept,
storyboard, or preview and asks, reply plainly — `approved, continue` or
`change <what> first: <…>`. Nothing is rendered finally, and no claim is
locked in, until you say so (assisted mode). In autonomous mode there are
no pauses — the assistant still records the preview result and stops if
anything is blocked.

> The stage-by-stage detail in the rest of this document (inputs, outputs,
> gates, artefacts) is for maintainers — as a user you only need this page
> plus [Using the Nine Prompts](PROMPTS.md).

## System at a glance

```mermaid
flowchart TD
    S0["Step 0 · Inventory"] --> S1["1 · Intake<br/>IntakeBrief"]
    S1 --> S2["2 · Research & claims<br/>ClaimsRegister"]
    S2 --> S3["3 · Creative direction<br/>CreativeDirection"]
    S3 --> S4["4 · Storyboard<br/>Storyboard"]
    S4 --> S5["5 · Audio direction<br/>SoundPlan"]
    S4 --> S6["6 · Asset prompts<br/>AssetPromptPack"]
    S5 --> S7["7 · Remotion handoff"]
    S6 --> S7
    S7 --> R1["Remotion implementation<br/>(official skills)"]
    R1 --> R2["Preview render"]
    R2 --> R3{"Human inspection<br/>& approval"}
    R3 --> R4["Final render"]
    R4 --> S8["8 · Production QA<br/>production · rights · claims · sync"]
    S8 -->|"fail / incomplete"| FIX["Fix at owning stage<br/>& re-render"]
    FIX --> S8
    S8 -->|"passed"| S9["9 · Final report<br/>& delivery"]
    S1 -.->|"blocked"| STOP["Stop — report blocker"]
    S2 -.->|"blocked"| STOP
```

## Deterministic CLI pipeline (Phases 1–4.1)

Alongside the nine prompt stages, the deterministic CLI
(`node scripts/cli/index.mjs`) implements the machine-checked core:
`brief create` → `claims create` → `analyze probe/scenes/audio` →
`genre list/validate/resolve` → genre-driven `editorial create` →
`editorial resolve` → `qa run` (evidence-based readiness gate, Phase 5; `qa freshness` detects stale reports (media bytes included, schema 1.1) → render `inspect run` (Stage 08 three-level inspection) → `revision plan/feedback/check` (bounded revision loop, default pass limit 2); `hardware detect|verify|profile|benchmark` reports verified acceleration backends with recorded CPU fallback (Phase 7); all 35 genre profiles are production-complete and strict-validated (Phase 8)), with every artefact registered in
`production-manifest.json`. Editorial assembly consumes the production
IntakeBrief/ClaimsRegister schemas, requires an explicit registered
`--genre-id` (which shapes narrative beats, techniques, pacing,
transitions, motion and CTA), joins audio analysis to its MediaIndex asset
by ID + SHA-256, and cross-validates the plan before writing it. See
`docs/USAGE.md` §15 for the command sequence and Phase 4.1 completion report
for the integration remediation record. Phase 5 (QA aggregation) is not
yet implemented; QA validators currently run via `scripts/qa/index.mjs`
against the prompt-workflow artefacts.

## The nine stages, in plain words

Before stage 1, the assistant checks what tools, files, and skills are
actually available on your machine, and tells you if something essential
is missing instead of pretending.

| Stage | What happens (plain words) | You may be asked to… |
| --- | --- | --- |
| **1 · Intake** | Writes down what your video is for, who it's for, how long, and which sizes (9:16, 16:9…). | Answer a few questions; supply your logo/product files |
| **2 · Claims** | Checks every factual statement ("saves 10 hours/week") against real evidence. Unsupported claims are dropped, not softened. | Provide evidence (docs, benchmarks, permissions) or accept the claim being removed |
| **3 · Creative direction** | Proposes **one** video idea that fits your audience and uses only approved claims. | Approve the concept (assisted mode) |
| **4 · Storyboard** | Turns the idea into scenes and shots with exact timings, text, and layouts for each size. | Approve the storyboard (assisted mode) |
| **5 · Audio** | Picks music and sound effects from your library — but only ones whose licence actually covers your use. No OK match → intentional silence. | Confirm if you want music, none, or your own recordings |
| **6 · Assets** | Prepares every picture: uses your real product/logo files as-is, plans generated or drawn visuals, records where each file came from. | Supply missing product shots/logo if asked |
| **7 · Build & preview** | Builds the video in Remotion and shows it in Studio (`http://localhost:3000`). | Watch the preview; say "approved" or what to change |
| **8 · QA checks** | Automatic checks: video size/format, loudness, licensed audio, claims backed by evidence, timing/sync. Failures are explained, never hidden. | Nothing — fix requests come back to the responsible stage |
| **9 · Final report** | A short, honest summary: files delivered, checks passed, anything still open. | Read it; publish the files yourself when ready |

Rules that apply at every stage:

- **Exact copy only:** on-screen claims use the exact approved wording —
  qualifiers are never dropped to save space.
- **Licence ≠ presence:** a sound or image being on your computer never
  counts as permission to use it; the system checks licences per file.
- **Blocked means stop:** if something essential is missing, the stage
  stops and says what's needed instead of guessing.
- **Measurements are real or marked missing:** loudness and similar values
  are reported only when a tool measured them.

## If something goes wrong

- **A stage says "blocked"** → provide what it asks for (a missing file,
  evidence, an approval) and repeat that stage's prompt. Don't skip ahead.
- **QA fails** → read the short reason, tell the assistant what to fix in
  plain words ("the music is too loud in the last scene"), let it fix and
  re-render, then re-run QA on the new file. Old measurements are never
  reused.
- **Preview looks wrong** → fix it *before* the final render, in Studio,
  while talking to the assistant. A good preview is not a pass — QA after
  the final render is what counts.
- **Silent sample audio:** the bundled sample product uses silent
  placeholder sounds, so its loudness check fails by design until real
  mastered audio is supplied. Everything else in sample preview QA passes.

> Developer detail (exact fields, validators, schema versions, rights
> semantics) lives in the [Usage Guide](USAGE.md),
> [Using the Nine Prompts](PROMPTS.md), and [`AGENTS.md`](../AGENTS.md) —
> deliberately not repeated here.
