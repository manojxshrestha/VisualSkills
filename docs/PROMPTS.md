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
- [Ready-made prompt: lyric coding video (any song)](#ready-made-prompt-lyric-coding-video-any-song)
- [Prompt recipes: ads, trailers, promos and every other video type](#prompt-recipes-ads-trailers-promos-and-every-other-video-type)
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

## Ready-made prompt: lyric coding video (any song)

Copy this prompt into your agent (OpenCode in your Remotion project, or any
terminal where the VisualSkills skill is available) and replace the two
bracketed parts. The agent does all setup itself — linking/copying the song,
timing the lines, rendering, inspecting, and QA. You only supply the song
path and the lyric lines.

```text
Use the VisualSkills skill at ~/VisualSkills/.agents/skills/visualskills/SKILL.md
to make a VSCode-style lyric coding video (genre film/music-video) for the
song at "<FULL PATH TO YOUR MP3>".

You handle all setup yourself — I will not do it manually:
1. Verify the MP3 exists at that path and ffprobe its exact duration.
2. Copy it into the project yourself as a real file:
   cp "<song path>" public/audio/<song-name>.mp3
   (in ~/VisualSkills/examples/sample-saas-ad if that is the project, or in
   this project's public/audio/). Never commit the MP3 — that folder is
   gitignored. Symlinks do not work with Remotion staticFile bundling.
3. Run `genre resolve` (film/music-video), then follow the VisualSkills
   workflow (genre -> editorial create -> qa run -> inspect).
4. Replace src/compositions/lyricLines.json with timed lines in the format
   [{start: <seconds>, segments: [[text, hexColor], ...]}] using MY lyrics
   below — never invent or paraphrase them. Lines type karaoke-style inside
   their timing windows; keep each line short enough to fit the editor
   (auto-fit shrinks the font, but prefer ≤55 chars/line).
5. Keep the real VSCode look: activity bar, explorer with file badges,
   breadcrumbs, minimap, syntax colors per segment, active-line highlight,
   live terminal panel. No text clipping at any timestamp — verify on
   rendered frames.
6. Render a 30-second preview in BOTH aspects and show me frames:
     npx remotion render src/index.tsx LyricCode9x16 out/preview-9x16.mp4 \
       --props='{"audioSrc":"audio/<song-name>.mp3","durationSeconds":<seconds>}' --frames=0-899 --concurrency=2
     npx remotion render src/index.tsx LyricCode16x9 out/preview-16x9.mp4 \
       --props='{"audioSrc":"audio/<song-name>.mp3","durationSeconds":<seconds>}' --frames=0-899 --concurrency=2
7. After I approve the preview, render the FULL song in both aspects
   (durationSeconds x 30 frames) to out/lyric-full-9x16.mp4 and
   out/lyric-full-16x9.mp4.
8. Run `inspect run` on both full renders, fix or explicitly accept-risk
   findings via the revision workflow, and finish with a `qa run` summary.
   Report final file paths and sizes. Committing code is fine, but never
   commit the MP3 or the rendered MP4s.

My timed lyrics:
<paste lines like:
[00:12.00] first lyric line
[00:17.50] second lyric line
…or plain lines with no timestamps — then estimate timings proportionally
per verse/chorus and tell me they need adjustment>
```

Notes:

- **No lyrics handy?** For a test render, say `use placeholder lines` — the
  demo lines already in `lyricLines.json` render the full workflow.
- **Both aspects:** 9:16 for Shorts/Reels/TikTok, 16:9 for YouTube. The same
  timed lyrics drive both; only framing and font size adapt.
- **Duration:** the agent measures it with ffprobe — you never need to state
  it yourself.
- **Any song path works** (Windows `C:\…`, `~/Music/…`, anywhere): the
  agent copies it into `public/audio/` itself; your original file is
  never moved or modified.

## Prompt recipes: ads, trailers, promos and every other video type

Pick the recipe for your video type, fill in the `<blanks>`, and paste it to
your agent (one message — the skill then runs all nine stages itself).
Supply the listed inputs alongside; anything you don't supply, the agent
will ask for or record as an explicit assumption. Aspect/duration defaults
below are starting points — override them in your message any time.

### Ads and promos

**Product commercial** (`commercial/product-commercial`) — *Supply: product footage/photos, one-line offer.*

```text
Use the VisualSkills skill to make a <30s, 16:9> product commercial for
<product>. Hero quality: <material/detail to feature>. Assets in <folder>.
End on our logo with CTA "<call to action>".
```

**App / SaaS promo** (`commercial/app-saas`) — *Supply: screen recordings or screenshots, verified metrics.*

```text
Use the VisualSkills skill to make a <60s, 16:9> SaaS promo for <app>.
Show the real workflow for <task>, highlight <benefit metric>, end with
"start free trial". Screen recordings are in <folder>.
```

**UGC / TikTok ad** (`commercial/ugc-tiktok`, `social/short-form-vertical`) — *Supply: creator clip or plain selfie-style brief.*

```text
Use the VisualSkills skill to make a <20s, 9:16> UGC-style ad for <product>.
Hook: "<personal problem line>". Show the result on camera, one casual CTA.
Keep it native and unpolished — no logo-first opening.
```

**E-commerce problem-solution** (`commercial/dropshipping`) — *Supply: before/after footage, verified offer terms.*

```text
Use the VisualSkills skill to make a <30s, 9:16> problem-solution ad for
<product>. Pain: <problem>. Be honest in the before/after proof. One CTA only.
```

**Video sales letter (VSL)** (`commercial/vsl`) — *Supply: your argument outline, proof points/testimonials, offer details.*

```text
Use the VisualSkills skill to make a <5-minute, 16:9> VSL for <offer>.
Structure: hook → problem → mechanism → proof → handle objections → offer
stack → CTA. Use only claims in my register, word-for-word.
```

**Crowdfunding pitch** (`commercial/crowdfunding`) — *Supply: prototype footage, reward tiers, campaign link/dates.*

```text
Use the VisualSkills skill to make a <2-minute, 16:9> crowdfunding video
for <project>. Lead with the mission, show the prototype working, present
reward tiers accurately, end with the funding deadline.
```

**Unboxing / tech review** (`commercial/unboxing-review`) — *Supply: the product, camera/phone footage.*

```text
Use the VisualSkills skill to make a <3-minute, 16:9> unboxing + review of
<product>. Keep the reveal chronological, show every included item, give an
honest pros/cons verdict at the end.
```

**Fashion lookbook** (`commercial/fashion-lookbook`) — *Supply: garment footage/photos, collection name.*

```text
Use the VisualSkills skill to make a <45s, 9:16> fashion lookbook for
<collection>. Show garments in motion (walk/drape/detail), keep styling
consistent, end with shop-the-collection CTA.
```

### Trailers, intros and openers

**Movie/game/book trailer** (`trailer/movie-game-book`) — *Supply: key scenes/clips, title, release date.*

```text
Use the VisualSkills skill to make a <60s, 16:9> teaser trailer for
<movie/game/book>. Promise the central question, escalate through the
score, end on title + <release date>. No spoilers.
```

**Event/festival teaser or aftermovie** (`trailer/event-festival`) — *Supply: event footage, dates/venue/lineup.*

```text
Use the VisualSkills skill to make a <45s, 16:9> aftermovie for <event>.
Build from establishing shots to peak crowd energy, cut on the music,
end with dates, venue and ticket CTA. Confirm all facts with me first.
```

**Logo reveal / sting** (`trailer/logo-reveal`) — *Supply: logo files, brand colors, sound logo if any.*

```text
Use the VisualSkills skill to make a <5s> logo reveal for <brand> from the
logo in <folder>. One clean gesture, lockup held at the end, sound logo
matched to the animation hit.
```

**Channel trailer** (`trailer/channel-trailer`) — *Supply: best clips from your channel, channel promise.*

```text
Use the VisualSkills skill to make a <45s, 16:9> channel trailer promising
<one-line channel promise>. Use my best-performing moments as proof and end
with one subscribe CTA.
```

**Stream overlay** (`trailer/stream-overlay`) — *Supply: streamer logo/colors, alert types.*

```text
Use the VisualSkills skill to build stream overlays for <channel>: alert
bursts, goal bar, lower-third and break screen as reusable animated
components that never cover gameplay.
```

**YouTube/podcast intro** (`trailer/youtube-podcast-intro`) — *Supply: channel logo, intro sting preference.*

```text
Use the VisualSkills skill to make a ≤5s intro sting for <show/channel>
that hands off straight into the cold open. Reusable per episode.
```

### Social and creator content

**Long-form vlog** (`social/long-form-vlog`) — *Supply: raw footage, episode premise.*

```text
Use the VisualSkills skill to edit a <12-minute, 16:9> vlog: <premise>.
Cold-open on the best moment, chapter the journey, end with the resolution
and a tease of the next episode.
```

**Talking-head educational** (`social/talking-head-educational`) — *Supply: script or talking points, any diagrams.*

```text
Use the VisualSkills skill to make a <6-minute, 16:9> talking-head lesson
teaching <one idea>. Claim → visual proof → recap per segment, captions on,
face never covered.
```

**Gaming montage** (`social/gaming-montage`) — *Supply: gameplay clips, music track (rights checked by QA).*

```text
Use the VisualSkills skill to make a <60s, 16:9> gaming montage from
<folder>. Stack the biggest plays on the music's peaks, speed-ramp into
clutches, keep HUD readable in 9:16 too.
```

**Multi-cam podcast** (`social/podcast-multicam`) — *Supply: per-camera recordings + audio.*

```text
Use the VisualSkills skill to edit <podcast name> episode <n> from the
multi-cam files in <folder>: active-speaker cuts, chapters, and three
9:16 clips for Shorts/Reels.
```

**Reaction/compilation** (`social/reaction-compilation`) — *Supply: source clips with creator credits.*

```text
Use the VisualSkills skill to make a <10-minute, 16:9> reaction compilation
around <theme>. Every clip gets an on-screen source credit; arc from hook
to verdict, rights-checked.
```

### Corporate, real estate and events

**Real-estate walkthrough** (`corporate/real-estate`) — *Supply: walkthrough footage, floor plan, listing facts.*

```text
Use the VisualSkills skill to make a <2-minute, 16:9> property tour for
<address/pricing>. Keep room order true to the floor plan, label each room
with dimensions, end with viewing CTA.
```

**Corporate testimonial/story** (`corporate/brand-testimonial`) — *Supply: interview recording, verified outcome metrics, release consent.*

```text
Use the VisualSkills skill to make a <90s, 16:9> customer story for <client>.
Their words carry it: problem → journey → measured outcome → brand close.
Use only register-verified numbers.
```

**Wedding/event highlights** (`corporate/wedding-event`) — *Supply: day's footage, names/date, vow/toast moments to protect.*

```text
Use the VisualSkills skill to make a <4-minute, 16:9> wedding highlight film
for <couple, date>. Emotional arc over chronology; keep vows and speeches
complete and verbatim; gentle grade, no gimmicks.
```

**Digital signage loop** (`corporate/digital-signage`) — *Supply: panel resolution, viewing distance, message.*

```text
Use the VisualSkills skill to build a seamless <20s loop> for a <panel size>
at <viewing distance>: one message, huge type, no visible loop seam.
```

**Automotive edit** (`corporate/automotive-motorsport`) — *Supply: vehicle footage, spec claims (verified only).*

```text
Use the VisualSkills skill to make a <45s, 16:9> automotive film for
<vehicle>. Detail tease → launch and handling proof → hero rest lockup.
Real engine audio, no fake speed.
```

**Fitness follow-along** (`corporate/fitness-follow-along`) — *Supply: exercise footage (front + side), workout plan.*

```text
Use the VisualSkills skill to build a <20-minute, 16:9> follow-along workout:
<plan>. Full body always visible, timers/rep counters, modification inset
for easier options. Real-time only.
```

### Education and training

**Online course lesson** (`education/online-course`) — *Supply: lesson outline/objectives, slides or screen recordings.*

```text
Use the VisualSkills skill to make lesson <n> ("<title>", <10 minutes, 16:9>)
teaching <objective>. Objective → concept → worked example → practice →
recap, chapters per objective.
```

**Animated explainer** (`education/explainer-2d3d`) — *Supply: the concept in 3–5 sentences, script if you have one.*

```text
Use the VisualSkills skill to make a <2-minute, 16:9> animated explainer
for <concept>. Problem → visual metaphor → mechanism step-by-step → recap.
Narration-synced builds, no text walls.
```

**SOP / onboarding** (`education/sop-onboarding`) — *Supply: the controlled SOP document (order matters).*

```text
Use the VisualSkills skill to turn SOP <id/version> into a <10-minute,
16:9> training video. Never reorder steps; warnings before their steps;
end with the completion checklist. Match the document exactly.
```

### Film, music and live performance

**Short film** (`film/short-film`) — *Supply: script/scenes, footage.*

```text
Use the VisualSkills skill to assemble my short film "<title>" (<10 min,
16:9>) from the footage in <folder>: three-act structure, protect dialogue
scenes and reaction beats, end on the closing wide.
```

**Documentary / video essay** (`film/mini-doc-video-essay`) — *Supply: research/sources, archival clips with credits.*

```text
Use the VisualSkills skill to make a <12-minute, 16:9> video essay arguing
<thesis>. Every claim gets an on-screen source; include the strongest
counterpoint fairly; archival material credited throughout.
```

**Music video / lyric video** (`film/music-video`) — *Supply: the song file + your timed lyric lines.*

```text
Use the VisualSkills skill to make a lyric coding video (genre
film/music-video) for the song at "<path>". You handle all setup yourself:
copy the MP3 into public/audio/ (never commit it), ffprobe its duration,
fill lyricLines.json with my timed lines below (never invent/paraphrase),
render 30s previews in 9:16 and 16:9 for my approval, then full renders,
inspect and qa run.
```
(See also [Ready-made prompt: lyric coding video](#ready-made-prompt-lyric-coding-video-any-song).)

**Stand-up / live performance** (`film/stand-up-live`) — *Supply: multi-cam recording + room audio.*

```text
Use the VisualSkills skill to edit my <30-minute, 16:9> stand-up set from
<folder>: performer singles and crowd reactions, never cut inside a setup,
preserve punchline pauses and laugh tails.
```

**3D / CGI / VFX edit** (`film/3d-cgi-vfx`) — *Supply: plates, tracked elements, effect brief.*

```text
Use the VisualSkills skill to composite <effect> into <plate footage>:
tracking-matched, light-matched, grain-matched. Declare any @remotion/three
or external render dependency explicitly — don't assume it's installed.
```

### Not sure which type?

Just describe the video in your own words — *"make me a 45-second promo for
my coffee shop's new drive-thru"* — and the skill's genre matching (or
`genre resolve`) will pick the right profile. The recipes above only exist
to save you from describing the format from scratch.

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
