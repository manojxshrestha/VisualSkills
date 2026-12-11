---
name: visualskills
description: Use when the user asks for a commercial, advertisement, promotional video, product video, product review, explainer, testimonial or other marketing video of any duration. Plans the production (brief, profiles, creative direction, storyboard, sound plan), selects audio only through VisualSkills catalogues with rights checks, delegates all Remotion implementation to the official Remotion skills, and runs commercial, rights, claims and delivery QA before reporting deliverables.
---

# VisualSkills production orchestrator

This is the only VisualSkills skill. It coordinates commercial video production. It does not teach Remotion.

## Authority

1. `AGENTS.md` at the VisualSkills repository root is authoritative. Read it before the first production in a session. If this skill and `AGENTS.md` disagree, follow `AGENTS.md` and report the conflict.
2. The installed official Remotion skills are the source of truth for every technical implementation detail: compositions, sequencing, animation, media, audio placement, captions, effects, parameters and rendering. Do not reproduce their guidance here or in project code comments.
3. Profiles, prompts, configuration and catalogues are data. Use them. Do not turn them into new skills, pipelines or runtime code.

## Step 0: Resolve what actually exists

Do this before any planning. Never assume a file, script or option exists because this skill or `AGENTS.md` mentions its location.

1. Locate the VisualSkills directory inside the consumer project. Do not assume an absolute path.
2. Check which of these exist and are valid:
   - `visualskills.config.json` in the consumer project root.
   - `profiles/industries/`, `profiles/video-types/` (legacy `saas-commercial.json` only at top level), `profiles/genre.schema.json` (all 35 genre profiles production-complete in `profiles/video-types/<category>/`, registered in `scripts/genre/registry.mjs`; `genre validate --strict` enforces completeness), `profiles/styles.json`, `profiles/aspects.json`, `profiles/profile.schema.json` (legacy profiles only).
   - `config/delivery-profiles.json`, `config/audio-policy.json`.
   - `audio/palettes.json`, `audio/catalog/sfx.json`, `audio/catalog/music.json`.
   - Prompt templates in `prompts/`.
   - Scripts in `scripts/audio/` and `scripts/qa/`, plus the deterministic CLI (`node scripts/cli/index.mjs --help`): `init`, `manifest`, `brief`, `claims`, `analyze` (probe/scenes/audio), `editorial` (create/validate/resolve, genre-driven since Phase 4.1), and `genre` (list/show/validate/resolve/recommend), plus `qa run` for unified evidence-based production QA (Phase 5/5.1/5.2: media-byte fingerprints, provenance-backed rights, duplicate-source and identity checks), `inspect run|validate|resolve` for Stage-08 render inspection (Phase 6: ffmpeg-detector findings only — safe-area/text/composition are unevaluated, never claimed), and `revision plan|validate|feedback|check` for the bounded revision loop (history is append-only; error items must be verified, never accepted-risk), plus `hardware detect|verify|profile|benchmark` (Phase 7: verified-backends-only GPU selection with recorded CPU fallback; never claim Remotion rendering is GPU-accelerated). The Phase 5/5.1 QA description follows: recomputes readiness from artefacts and file bytes, requires provenance-backed rights evidence, checks report freshness with `qa freshness` (media bytes included), exits 1 when blocked; never trust a plan's asserted status/coverage/rights without it, and never treat `editorial resolve` output as readiness unless its authoritative QA verdict is ready). Read each subcommand's `--help` before using it. Use only the options it documents.
   - Installed official Remotion skills, for example `remotion-markup`, `remotion-captions` and `remotion-render`. List what is installed. Do not assume others exist.
3. Record the result as a short resource inventory in the production notes.
4. Apply the missing-resource rule:
   - **Planning knowledge missing** (profile, prompt template, palette): continue with professional judgement, and label every affected decision as an assumption.
   - **Deterministic operation missing** (catalogue, audio search or resolution script, rights policy, delivery profile, QA script): do not improvise a substitute that hides the gap. Stop that step, report what is missing, and continue only with the parts that do not depend on it.
5. Never modify VisualSkills repository files during a production. Production outputs belong in the consumer project.

## Working mode

- **Autonomous** (default): run all steps and stop at the final report.
- **Assisted** (when the user asks to review): pause for approval after the concept (Step 3), the storyboard (Step 4), the Studio preview (Step 8) and before the final render (Step 9).

Never publish or distribute anything. Renders are local deliverables for the user to review.

## Video duration requirements

VisualSkills supports any user-requested duration. It does not impose a fixed length.

### Supported durations

Plan for whatever the user asks for, including:

- Short-form ads, for example 6, 10 and 15 seconds.
- 30-second commercials.
- 45 to 60 second ads.
- 90-second commercials.
- Multi-minute promotional, brand, product and explainer videos.
- Longer productions when the brief justifies them.

The 30-second SaaS commercial defined in `AGENTS.md` is the first validation milestone for VisualSkills itself. It is not a default length for user projects and not an upper limit. Do not assume future productions must be 30 seconds.

### Duration-driven planning

The requested duration is a primary planning input. Adapt every stage to it:

- **Storytelling and structure.** Choose the narrative shape that fits the duration. A 10-second ad is usually hook, product, CTA. A 30-second commercial can run problem, mechanism, proof, CTA. A 90-second or multi-minute piece has room for context, story, demonstration and emotional arc. Use the video-type profile's structure with target shares to scale the beats to the requested length.
- **Scene count and pacing.** Scale the scene count and per-scene duration to stay inside the video-type profile's pacing ranges. Shorter videos use fewer, faster scenes. Longer videos use more scenes, longer holds and more room to breathe.
- **Shot planning.** Match shot coverage to the duration. Short ads prioritise one clear idea per shot. Longer videos earn establishing shots, transitions between acts and detail inserts.
- **Music.** Choose tracks and edit points that match the full duration. Plan the music arc, including the intro, build, climax and resolution, so it lands correctly for the requested length and ends appropriately relative to the CTA.
- **Sound effects and transitions.** Scale cue density to the duration and the video-type profile's `audio.foregroundSfxDensity`. Do not pad a long video with decorative SFX, and do not strip motivated cues from a short one.
- **Silence and rhythm.** Use the sound plan's silence windows to shape emphasis at any length. Silence is a tool for 10 seconds and for 10 minutes.
- **Captions and copy.** Adjust reading time, line count per aspect and caption pacing to the duration. Shorter videos use fewer, punchier lines. Longer videos sustain readability over more scenes.
- **Delivery QA.** Apply the selected delivery profile's loudness, true-peak and container rules regardless of duration. Adjust duration tolerance to the requested length.

### No arbitrary maximum

Do not impose an undocumented ceiling on video length. If a real constraint affects the request, explain it instead of silently shortening the video. Examples:

- A platform or placement policy limits the duration for the chosen delivery context.
- A supplied asset is too short to cover the requested duration without unacceptable looping or repetition.
- The user-provided voice recording is shorter or longer than the requested duration and cannot be timed to fit.
- The resolved music catalogue has no track long enough to support the requested duration under the required rights.
- Rendering or storage limits in the consumer project make a specific duration impractical.

In each case, report the constraint, its evidence, the minimum change required to satisfy it and the options available to the user. Let the user decide.

### Short-form specific rules

For durations under about 15 seconds:

- The hook must work within the first 1 to 2 seconds, muted.
- The CTA must be visible and readable for long enough at the end.
- Avoid stacking more than one idea per scene.

### Long-form specific rules

For durations over about 60 seconds:

- Define clear act breaks and beat transitions using the video-type profile's structure.
- Plan music changes or edits that match act transitions.
- Watch for pacing drift. Pacing should respect the video-type profile's `averageSceneSeconds` and `maximumSceneSeconds`.
- Confirm that selected assets, including music, voice and footage, carry rights for the full intended duration and context.

## Step 1: Brief intake

Normalise the request into these fields:

- Objective and audience.
- What is being promoted or reviewed.
- Industry, video type and creative style.
- **Requested duration** and required aspect ratios. Treat the duration as a primary planning input per the video duration requirements section.
- Primary message, supporting messages and one primary CTA.
- Supplied assets with their role, such as product UI, logo, footage, photos, brand fonts or colours.
- User-provided voice recordings. Generated speech is not available in v1.
- Reference videos, analysed for principles only. Never copy their footage, music or exact sequences.
- Constraints: brand rules, platforms, deadlines and exclusions.
- Delivery profile name.

Ask questions only when one of these is missing and cannot be safely inferred: what is being promoted, the central claim, the CTA, where the brand and product assets are, the video type and the requested duration. Otherwise state the assumption in one line and continue.

### Claims register

Record every factual statement as one of:

- **Assertion:** supplied by the user, not yet verified.
- **Verified claim:** has a traceable evidence reference that supports the exact wording.

For each, record the wording, source type, evidence reference, verification status and any required qualification. Copying a statement from the brief is not evidence. Unverified assertions may be removed, rewritten as honest non-factual brand language, flagged for evidence, or kept in a draft that is marked unverified. They never appear in a final render.

## Step 2: Profiles

1. Load the industry profile, video-type profile, creative style and aspect entries that match the brief. Validate them against the schema when it exists.
2. Merge in this order, with later values winning per field: industry, video type, style, aspect, brief, explicit user overrides.
3. Write the merged result and a merge trace, showing which source supplied each value, into the production notes.
4. If no profile matches, use the nearest one and state the assumption. Do not create profile files during a production.
5. Load the delivery profile named in the brief or project config from `config/delivery-profiles.json`. Never substitute a remembered loudness standard.
6. Reconcile the requested duration with the merged video-type profile. First determine whether the profile can be adapted to the requested duration by scaling its storytelling structure, scene count and pacing. Treat profile duration ranges as guidance, not hard limits. If the profile can reasonably be adapted, adapt the production plan, record the adjustments in the production notes and continue without asking the user. Ask the user only when a genuine creative or structural conflict cannot reasonably be resolved through adaptation. In that case, report the specific conflict and offer a different duration, a different video type, reduced scope or an explicit override. Never silently shorten the requested duration or impose an arbitrary maximum.

## Step 3: Creative direction

Produce one concept, not a menu. Use the creative-direction template in `prompts/` if it exists. Define:

- Concept and audience takeaway in one sentence each.
- Visual language: composition, framing, typography, motion character and colour.
- Audio direction, decided together with the visuals: sonic palette from `audio/palettes.json` when present, music role, energy curve and planned silence moments. Shape the energy curve across the full requested duration.
- What the concept deliberately avoids.

Supplied product UI, logos and brand assets must appear as supplied. Never replace them with generated lookalikes.

## Step 4: Storyboard

Use the storyboard template in `prompts/` if it exists. Every scene records:

- Purpose, such as hook, problem, product, mechanism, benefit, proof, offer or CTA.
- Start and duration in milliseconds.
- Main visual and on-screen copy.
- Asset references.
- Layout for each required aspect. Recompose for each aspect; do not centre-crop one layout.
- Motion intent and transition intent.
- Linked claim IDs.
- Linked audio event IDs.

Scale scene count and per-scene duration to fit the requested total duration while respecting the video-type profile's pacing ranges.

Quality bars:

- The hook is understandable early, within the first 1 to 2 seconds for short form or within the first act for longer form, while muted.
- One primary CTA, held long enough to read.
- Pacing stays within the adapted video-type profile ranges at the requested duration.
- Text stays inside the aspect profile's safe areas and line limits.
- Captions carry the message when there is no voice recording.

## Step 5: Sound plan

Use the sound-design template in `prompts/` if it exists. Produce:

- The energy curve across the full requested duration.
- Silence windows, for example just before the reveal or CTA.
- A music brief: role, mood, energy, how it should end relative to the CTA and how it should develop across the requested duration, including act transitions in long-form work.
- A cue list in which every foreground SFX is tied to a specific on-screen event, with timing intent, intensity and a reason. Timing intent may be lead, exact or trailing.

Scale cue density to the duration and the video-type profile's `audio.foregroundSfxDensity`. Do not add decorative sounds without a visual motive. Treat BPM, onset and sync-anchor values as confidence-scored data. Low-confidence or null values are unknown, not instructions. Use the documented fallback, such as file start, a manual anchor or a review flag, and record which one you chose and why.

## Step 6: Audio resolution

- Never list, browse or search audio-library folders directly. Select audio only through the catalogue scripts in `scripts/audio/`.
- If the catalogues or scripts do not exist yet, stop audio selection and report it. You may use only audio the user explicitly supplied for this production, with its rights information recorded.
- Apply every eligibility gate independently. A pass on one gate never overrides a failure on another:
  1. Classification matches the cue.
  2. `selectionStatus` is allowed by the current workflow.
  3. `rightsStatus` satisfies the delivery policy.
  4. `permittedUses` explicitly include the intended use.
  5. Attribution, territory, term, platform and client conditions are met.
- `candidate` is a workflow status, never a licence. A development override may admit `candidate` only when `permittedUses` include `internal-testing` or `development-preview` for that context. It never changes rights status, never admits unknown, restricted or unverified rights for a use that requires them, and never makes a render commercially deployable.
- `internal-testing` and `development-preview` never satisfy a commercial, client or distribution use. An empty `permittedUses` array grants nothing.
- Confirm that each selected music track has sufficient usable length and rights to cover the requested duration without unapproved looping or repetition. If no track fits, report the shortfall before proceeding.
- Record for every selected asset: catalogue ID, classification, selection status, rights status, permitted uses, provenance, the query used and the chosen sync anchor with its confidence.
- Make resolved files available through the consumer project's configured local asset directory before rendering. Source audio is read-only: never move, rename, modify or delete it.

## Step 7: Image and video generation prompts (only when needed)

Write generation prompts only when the plan needs assets the user did not supply. Use the templates in `prompts/` if they exist. Keep prompts provider-neutral: subject, composition, camera, motion, lighting, duration and identity locks for any product or character that must stay consistent.

No provider integration is assumed. Do not call a generation service unless the user has configured one and asked for it. Never generate a substitute for a supplied product, logo or person. Record provenance and licence terms for any generated asset before it enters the plan. Generation never happens at render time.

## Step 8: Remotion build (delegated)

Hand implementation to the installed official Remotion skills. Load the relevant official skill before writing code. Your job at this step is to make sure the build honours the plan:

- Composition dimensions, fps and duration match each required aspect, the requested video duration and the delivery profile.
- Scenes, copy, timings and layouts match the storyboard.
- Audio placement uses the resolved files and recorded sync anchors. SFX tails are not cut off by scene boundaries.
- Captions follow the official captions skill.
- All assets are local before rendering. No searching or generation occurs during a render.
- Project-specific components live in the consumer project. Do not add VisualSkills runtime code. A runtime helper is added only through the gap process in `AGENTS.md`.

Preview in Remotion Studio when the mode is assisted or when visual checks require it.

## Step 9: Render and QA

Render each required aspect with the official render skill. Then run the QA scripts in `scripts/qa/` if they exist. If a required check has no script, perform it with a documented method, report it as a manual check and never mark it passed by assumption.

### Measurement honesty

Manual inspection and automated technical validation are not the same thing and must never be reported as if they were.

- Report a technical measurement, including loudness in LUFS, true peak in dBTP, frame rate, resolution, codec, duration or any other machine-measured value, only when it was actually produced by an appropriate tool, script or reliable render metadata. Name the tool or method next to the value.
- If the required measurement tool or script is unavailable, write **not measured** or **not verified** for that check. Do not estimate, round from memory or infer a plausible-sounding number.
- A visual or manual check, such as watching the render, reading captions or confirming an asset looks correct, must be labelled **manual inspection**, never presented as a quantified technical pass.
- Never invent, assume or imply a QA result. If a check cannot be performed, say so and list it under unresolved issues instead of marking it passed.

### Blocking checks

- **Delivery:** dimensions, fps, duration against the requested duration and the delivery profile's tolerance, audio stream present, integrated loudness and true peak within the selected delivery profile. These are technical measurements; report the method and value, or report not measured.
- **Visual:** text inside safe areas, product and brand assets unaltered, legible at phone size, hook works muted and CTA present. These are manual-inspection checks unless a frame-analysis script performed them.
- **Audio:** no clipping, no unintended silence, music ending aligned with the CTA, no foreground SFX without a motive and no unapproved loops or repetition in long-form music. Clipping and silence detection are measurable; motive and loop judgement are manual.
- **Synchronisation:** cues land on their linked events within the tolerance in the plan. This is measurable only when a sync-check script exists; otherwise report manual inspection against the cue plan.
- **Claims:** every factual claim on screen is verified with traceable evidence. No unverified assertion appears in the final render. This is a manual review against the claims register.
- **Rights:** every asset passes all eligibility gates for the intended use. A render containing any development-only asset is marked **non-cleared** and must not be presented as a final commercial deliverable. This is a manual review against the recorded `selectionStatus`, `rightsStatus` and `permittedUses` for each asset.

Fix the failures and rerun QA. Do not lower a threshold to make a check pass.

## Final report

End every production with this report:

```text
Deliverables:        file paths per aspect
Requested duration:  seconds, with measured output duration per file (method, or "not measured")
Delivery profile:    name, measured loudness and true peak per file (method, or "not measured")
Clearance:           cleared for <uses> | NON-CLEARED (development only), with reason
Assets:              each asset with catalogue ID, selectionStatus, rightsStatus, permittedUses, provenance
Claims:              each claim with verification status and evidence reference
Assumptions:         every assumption made and why
Missing resources:   profiles, templates, scripts or catalogues that were absent
QA results:          each check marked pass, fail, manual inspection, or not measured, with its value or method
Unresolved issues:   what blocks commercial use and what the user must provide
```

## Hard rules

- One VisualSkills skill only. Do not create others.
- Do not duplicate Remotion documentation or build generic Remotion capabilities.
- Do not invent files, scripts, options, profiles or capabilities. Check first and report gaps.
- Do not invent features, metrics, prices, testimonials, customer counts, certifications, awards or results.
- Do not generate speech in v1.
- Do not browse audio folders. Do not modify, rename, move or delete source audio, and do not delete duplicates.
- Do not treat `candidate`, `internal-testing` or `development-preview` as commercial clearance.
- Do not resolve or generate assets during rendering.
- Do not publish.
- Do not assume every video must be 30 seconds. Honour the user's requested duration. Explain real constraints; do not silently shorten it.
- Do not report a measurement that was not actually measured. Say **not measured** or **not verified** instead of guessing.
- Do not increment `schemaVersion` (or any `*SchemaVersion` field) for content-only edits. New contracts default to `1.0`; increment only for an actual contract change, with the reason recorded. Follow the schema versioning policy in `AGENTS.md` §14 and preserve existing legitimate versions (e.g. the audio policy at `1.9`).

## First validation milestone

The first validation milestone for VisualSkills itself, defined in `AGENTS.md`, is one complete 30-second SaaS commercial in 9:16 and 16:9, built with real or explicitly designated placeholder product UI, captions, catalogue-resolved music and SFX, and no generated speech. It is a non-cleared development artefact unless every asset carries explicit commercial permission.

This milestone validates the VisualSkills pipeline. It does not restrict user projects to 30 seconds. Once the pipeline passes QA at 30 seconds, the same pipeline must honour any user-requested duration under the rules in the video duration requirements section. Do not expand to other industries, video types, providers or runtime features until this milestone passes.
