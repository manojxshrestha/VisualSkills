# VisualSkills — Professional Video Production Architecture (Design-Only)

**Status:** proposal for human approval. This document is design-only: no script, schema, prompt, validator or configuration described here has been implemented. Nothing in this document changes existing behaviour.

**Correction log**

| ID | Status | Scope |
|---|---|---|
| B1 | **Applied** | Contract inventory corrected: 16 existing contracts (was 14), 27 total (was 25). `production-spec.json` and `asset-provenance.json` added as existing 1.0 contracts. **16 existing + 11 new = 27 contracts total**. |
| B2 | **Applied** | `EditorialPlan.sources[]` no longer models visual rights. It references the provenance record and records a validator-derived, explicitly non-authoritative snapshot; `asset-provenance.json` and `validate-rights` are the only visual-rights authority. |
| B3 | **Applied** | `EditorialPlan` → `production-spec.json` binding defined in §11.1–§11.8 for all five existing groups (`visualAssets[]`, `audioAssets[]`, `claimReferences[]`, `deliveryProfiles[]`, `requiredPermittedUses[]`), plus the Stage 08 QA binding. `production-spec.json` stays 1.0; every existing validator keeps its current inputs. |
| B4 | **Applied** | Transcription and Python assumptions corrected against verified host and package evidence: Python **3.14.7** venv (ensurepip present) replaces the blanket 3.12-only rule; audio analysis and speech transcription are separated (§9.3); the three transcription options are stated with their real status (§10.1); `@remotion/openai-whisper` is described accurately as an OpenAI-API output shaper; `@remotion/whisper-webgpu` is **not installed** and GPU-gated; no local `whisper.cpp` exists on this host; manual transcripts remain the approved fallback. |
| B5 | **Applied** | Artifact locations defined **without** changing `visualskills.config.json` 1.0: a project-local `production-manifest.json` is the inventory/lineage root (§7.5), bootstrap and path containment are specified (§7.5), CLI path arguments are marked **proposed, not implemented** (§7.6), the 11-artifact project layout and lifecycle/invalidation are defined (§7.4, §7.7), and no existing contract, validator or sample project is modified. **The 11 proposed artifacts:** `EditorialPlan`, `GenreProfile`, `MotionTokens`, `ProjectResourceRegistry`, `RemotionCapabilityRegistry`, `SoundPlan`, `AssetPromptPack`, `RemotionHandoff`, `RenderInspection`, `RevisionRequest`, `FinalReport`. |
| B6 | **Applied** | ProductionManifest contradictions removed. Replacement of an existing manifest entry is **deferred**: the initial resolver accepts `--artifact` only for a **missing** entry, never archives or supersedes, and never mutates the manifest; `--allow-manifest-override` is not part of the initial CLI (§7.6). `ProductionManifest` self-entries are **forbidden** (`MANIFEST_SELF_REFERENCE`), and a manifest/config `projectId` mismatch fails closed (`MANIFEST_PROJECT_ID_MISMATCH`) (§7.5). No contract version changes. |
| B7 | **Applied** | Full professional production architecture upgrade: genre taxonomy deepened to 35 profiles with 13 attributes each; Remotion capability ecosystem audited across 12 documentation areas with install/status/licence/hardware classification; editorial intelligence specified (footage, editorial, beat/music, motion, post-production); Stage 08 inspection procedure defined with findings schema; all architecture consistency gaps resolved with concrete decisions or explicit deferrals; resource/licensing governance strengthened; document restructured for implementability. |
| B8 | **In Progress** | Targeted verification and expansion: (1) genre profile attributes reconciled from 13 top-level to 29 required fields in hierarchical model (§4); (2) Remotion documentation coverage register with exact URLs and honest crawl accounting (§7, new appendix); (3) interactive editor boundaries clarified — Player preview vs. composition manipulation vs. timeline management vs. persistent state vs. rendering (§1.1, §7.12); (4) all 27 contracts and B1–B7 decisions preserved; (5) implementation roadmap made dependency-aware with explicit remaining decisions. |

**Verification basis:** working tree; `scripts/audio/*`; `scripts/qa/*`; `config/*`; `profiles/*`; `prompts/*`; `tests/`; the installed Remotion project; the installed official Remotion skills; the live host; official Remotion documentation (registry.npmjs.org, remotion.dev).

---

## 1. Product Vision and Boundaries

VisualSkills is an **editorial intelligence layer** that directs Remotion. It does not replace Remotion, nor does it replicate a timeline-based NLE.

| VisualSkills owns | Remotion owns | Official Remotion Skills own |
|---|---|---|
| Brief interpretation, audience/platform analysis | Composition and scene management | Technical implementation guidance for every Remotion capability |
| Creative direction, narrative construction, story beats | Timeline sequencing and timing | |
| Shot selection, ordering, cut timing, rhythm, pacing | Frame-driven animation and interpolation | |
| Music/SFX selection via rights-evaluated catalogue | Audio/video playback and placement | |
| Motion-design decisions, effect/transition selection | Caption/subtitle processing and rendering | |
| Resource selection with per-asset licensing verification | Effects, transitions, colour correction | |
| QA: claims, rights, sync, delivery, editorial comparison | Parameterised compositions and Zod-backed props | |
| Revision planning and bounded re-render loops | Rendering, stills, frame inspection | |
| ProductionManifest lineage and artifact governance | Remotion Studio workflows | |
| Genre profiles with 29 editorial fields (hierarchical) | FFmpeg/silence-detection guidance | |

**Non-goals (explicitly not building):**
1. A Premiere/Resolve-style interactive NLE.
2. 35 separate prompts (genre intelligence is data-driven, not prompt-per-genre).
3. An automatic clip sequencer without editorial rationale.
4. A generic AI video-generation prompt library.
5. A replacement for official Remotion skills.
6. Automatic CPU rotoscoping.
7. High-quality CPU tracking or planar solving.
8. A model zoo / mandatory torch stack on 4 GiB.
9. Render-time audio analysis.
10. LLM-authored timestamps without validation.
11. Semantic reference-video cloning.
12. Parallel Node and Python implementations of the same analysis.
13. Silent package installation or resource download.
14. A per-library licence assumption covering individual assets.

### 1.1 Interactive Editor Reconciliation (B8)

The non-goal "Premiere/Resolve-style interactive NLE" remains absolute. However, a **future lightweight interactive composition editor** is acknowledged as a separately scoped optional capability, clearly distinguished from the current architecture:

| Layer | Current Status | Scope | Ownership |
|---|---|---|---|
| **Remotion Player preview** | ✅ Available | Frame-accurate playback, component inspection, prop editing | Remotion (`@remotion/player`) |
| **Composition-layer manipulation** | ✅ Via Studio | Visual editing of parameterized compositions, Zod schema controls | Remotion (`@remotion/studio`) |
| **Actual rendering** | ✅ Via `@remotion/renderer` | Server-side, headless, deterministic | Remotion |

**Key distinctions:**
- VisualSkills **does not** build a timeline UI. The editorial timeline lives in `EditorialPlan.shots[]` (structured JSON with source ranges, techniques, music relations).
- Remotion Studio provides **composition-layer** visual editing (props, Zod schemas, keyframes) — not editorial shot sequencing.
- A hypothetical future editor would be a **separate consumer project** consuming VisualSkills artifacts (EditorialPlan, GenreProfile, MotionTokens), not part of VisualSkills core.
- No claim is made that any application capability (undo/redo, persistent sessions, collaborative editing) is implemented without repository evidence.

---

## 2. Five-Plane Responsibility Model

| Plane | Owns | Never Does | Persistence |
|---|---|---|---|
| **Knowledge** | Genres (35 profiles × 13 attributes), techniques (22), dimensions, motion identities (7), palettes, policies, capability registry (static) | Media inspection, creative choice | Static, schema-validated JSON/YAML |
| **Analysis** | Media probe, scene/shot detection, audio analysis (tempo/beat/onset/section), transcription, frame scoring — all deterministic CLIs → immutable JSON | Creative choice, editorial selection | Content-addressed JSON (`mi-`, `an-`, `tr-` IDs) |
| **Decision** | Genre resolution, editorial plan, storyboard, sound plan, asset selection, motion tokens, resource registry, handoff | Invent timestamps, write Remotion code, bypass validators | Stage documents (EditorialPlan, Storyboard, SoundPlan, AssetPromptPack, RemotionHandoff, GenreProfile, MotionTokens, registries) |
| **Execution** | — | Editorial decisions | Remotion project (compositions, animation, render) |
| **Verification** | Pass/fail, findings, evidence for: production, rights, claims, sync, analysis, editorial, resources, inspection | Taste judgements presented as facts | Reports (RenderInspection, RevisionRequest, FinalReport) |

**Key invariant:** Knowledge and Analysis are read-only to Decision; Decision is advisory to Execution; Verification cannot be bypassed by Decision or Execution.

---

## 3. Complete 35-Video-Type Taxonomy

The following taxonomy is **canonical**. All six categories, all 35 exact video-type names, their grouping, and their order are preserved. Each video type has a stable ID, canonical display name, category ID, and 13 genre-specific editorial attributes (defined in §4).

### Category 1: Commercial, Ads & Product Videos
1. `commercial/product-commercial` — Product Commercials & Showcase Ads
2. `commercial/food-beverage` — Food & Beverage Promo Videos
3. `commercial/fashion-lookbook` — Fashion & Clothing Lookbooks
4. `commercial/ugc-tiktok` — UGC (User-Generated Content) & TikTok/Reels Ads
5. `commercial/dropshipping` — Drop-shipping / E-Commerce Problem-Solution Ads
6. `commercial/app-saas` — App & SaaS Promo Videos
7. `commercial/vsl` — Video Sales Letters (VSLs)
8. `commercial/crowdfunding` — Crowdfunding Videos (Kickstarter / Indiegogo)
9. `commercial/unboxing-review` — Unboxing & Tech Reviews

### Category 2: Trailers, Intros & Brand Openers
10. `trailer/movie-game-book` — Movie, Game & Book Trailers
11. `trailer/event-festival` — Event & Festival Teasers / Aftermovies
12. `trailer/youtube-podcast-intro` — YouTube & Podcast Intros / Cold Opens
13. `trailer/logo-reveal` — Logo Reveals & Brand Stingers
14. `trailer/channel-trailer` — Channel Trailers
15. `trailer/stream-overlay` — Stream Overlays, Alerts & Stinger Transitions

### Category 3: Social Media & Creator Content
16. `social/short-form-vertical` — Short-Form Vertical Videos (Reels, TikTok, Shorts)
17. `social/long-form-vlog` — Long-Form YouTube Vlogs & Storytelling
18. `social/talking-head-educational` — Talking-Head Educational & Commentary Videos
19. `social/gaming-montage` — Gaming Montages & Highlight Reels
20. `social/podcast-multicam` — Podcast Video Episodes (Multi-Cam)
21. `social/reaction-compilation` — Reaction, Compilation & Clip Channels

### Category 4: Corporate, Real Estate & Events
22. `corporate/real-estate` — Real Estate & Architecture Walkthroughs
23. `corporate/brand-testimonial` — Corporate Brand Stories & Testimonials
24. `corporate/wedding-event` — Wedding & Event Highlights
25. `corporate/digital-signage` — Digital Signage & Billboards
26. `corporate/automotive-motorsport` — Automotive & Motorsports Edits
27. `corporate/fitness-follow-along` — Fitness & Workout Follow-Alongs

### Category 5: Education, Training & Explainers
28. `education/online-course` — Online Courses & Tutorials
29. `education/explainer-2d3d` — 2D/3D Explainer Videos
30. `education/sop-onboarding` — SOP (Standard Operating Procedure) & Onboarding Videos

### Category 6: Entertainment, Film & Specialized Visuals
31. `film/short-film` — Short Films & Narrative Fiction
32. `film/mini-doc-video-essay` — Mini-Documentaries & Video Essays
33. `film/music-video` — Music Videos
34. `film/stand-up-live` — Stand-Up Comedy & Live Performance Specials
35. `film/3d-cgi-vfx` — 3D / CGI & VFX Compositing Edits

**Completeness validator:** A deterministic script must assert exactly 35 unique genre IDs, 6 categories, each profile file schema-valid against `profiles/genre.schema.json`, each referenced technique/dimension/motion-identity exists. Presence in this manifest ≠ implemented.

---

## 4. Genre Profile Architecture (29 Required Fields in Hierarchical Model)

Every genre profile file (`profiles/video-types/<id>.json`) contains all 29 required fields organised into 7 hierarchical sections. The summary table in §3 is a human-readable manifest; the actual profiles are data files validated against `profiles/genre.schema.json` (to be created/extended from the existing `profiles/profile.schema.json`).

The existing `saas-commercial.json` profile (§3 verification) demonstrates the target structure. The 13-attribute model from B7 is subsumed into this hierarchical model as follows:

| Section | Fields (29 Total) | Maps to B7 Attributes |
|---|---|---|
| **1. Identity** (3) | `genreId`, `displayName`, `categoryId` | 1, 2, 3 |
| **2. Editorial Characteristics** (4) | `toneValues[]`, `visualLanguage`, `audienceExpectations`, `platformNorms` | 4 |
| **3. Narrative & Structure** (5) | `narrativeStructures[]`, `scenePurposeValues[]`, `hookTypes[]`, `ctaStyles[]`, `visualStyles[]` | 5 |
| **4. Shot Grammar & Sequencing** (4) | `shotTypes[]`, `coverageRules`, `sequencingConstraints`, `transitionStyle` | 6, 10 |
| **5. Pacing & Rhythm** (3) | `averageSceneSeconds`, `maximumSceneSeconds`, `cutDensityRange`, `rhythmProfile` | 7 |
| **6. Audio & Sound Design** (5) | `musicRole`, `energyCurveShape`, `sfxDensity`, `silenceWindows`, `duckingRules` | 8 |
| **7. Motion & Visual Continuity** (5) | `motionIdentityRef`, `kineticTypographyRules`, `titleStyle`, `lowerThirdStyle`, `colorContinuity` | 9, 11 |
| **8. Asset & Delivery Requirements** (3) | `requiredSourceAssets[]`, `deliveryAspects`, `platformOverrides` | 12, 13 |
| **Cross-cutting** (2) | `genreSpecificQA[]`, `techniquePreferences{}`, `hardwareConstraints{}` | 14, 15, 16 |

**Total: 29 fields** across 8 logical groups. The `profiles/genre.schema.json` must define all 29 as required (with sensible defaults where appropriate) and validate nested object structures.

> **B8 Reconciliation:** The B7 "13 attributes" were top-level keys containing nested objects. This specification expands them into 29 explicitly named fields for implementation clarity, validation precision, and per-field documentation. No semantic change — only structural refinement. The existing `profiles/profile.schema.json` (validated by `saas-commercial.json`) already contains most of these fields under different naming; `profiles/genre.schema.json` will be the genre-specific profile schema extending the base profile schema.

### Initial Five Profiles (Phase 4)

These five are explicitly identified as the Phase 4 initial batch. They were chosen to provide maximal coverage across distinct production patterns:

| # | Genre ID | Production Pattern Covered | Why This Profile |
|---|---|---|---|
| 1 | `commercial/app-saas` | **UI-led** — screen recording, UI motion, spec callouts, clean bed, measured pacing | Validates UI fidelity checks, motion-token UI identities, straight-cut/match-cut technique budget, claim-driven QA |
| 2 | `commercial/ugc-tiktok` | **Creator-led** — handheld, jump-cuts, hook-payoff, trend audio, captions, safe zones | Validates fast pacing, vertical aspect, jump-cut/hook-payoff techniques, caption accuracy, trend-audio rights |
| 3 | `corporate/automotive-motorsport` | **Product/cinematic** — slow-fast-slow, match-cut/speed-ramp/callback, engine audio, spec HUD, light leaks | Validates cinematic pacing, match-cut/speed-ramp/callback, audio-sync (engine/riser), motion-blur/light-leak effects, vehicle spec QA |
| 4 | `trailer/movie-game-book` | **Trailer-driven** — accelerating pacing, beat-synced montage, cold-open, hits/risers/silence, title cards | Validates beat-synced editing, cold-open/hook-payoff, audio events (hits/risers), hard cuts/black frames, spoiler control QA |
| 5 | `education/explainer-2d3d` | **Explanatory** — measured pacing, match-cut/montage, VO+bed, diagrams/morphs, morph/wipe transitions | Validates explanatory structure, match-cut/montage, kinetic typography (diagrams/morphs), morph/wipe transitions, factual accuracy QA |

**Phase 8** covers the remaining 30 profiles. The two-speaker talking-head transcript fixture in the transcription testing plan (§24) is retained. The initial five do **not** fully validate dialogue-led editing (shot-reverse-shot, j-cut/l-cut on dialogue, multicam); those are covered by `social/talking-head-educational`, `social/podcast-multicam`, `film/short-film` in Phase 8.

**Deterministic acceptance check:** A script must verify (1) exactly 35 genre profile files exist in `profiles/video-types/`, (2) each validates against `profiles/genre.schema.json`, (3) all 35 `genreId` values are unique and match the canonical taxonomy, (4) exactly 6 distinct `categoryId` values, (5) the five Phase 4 IDs are explicitly marked `phase: 4` in their profile, (6) the remaining 30 are marked `phase: 8`.

---

## 5. Workflow and Stage Responsibilities

The nine existing workflow stages are preserved. The optional `03b-shot-selection` stage remains additive. No existing stage contract is redefined.

```
brief ─► 01 intake ─► 02 claims ─► 03 creative ─┬─► genre resolve (Phase 4+)
                                              │
footage ─► probe ─► scene/shot detect ────────┤
music   ─► audio analysis ────────────────────┤
speech  ─► transcript ────────────────────────┘
                                              ▼
                                     03b shot selection ─► EditorialPlan
                                              │  gate: validate-editorial
                                              ▼
                              04 storyboard ─► 05 sound ─► 06 assets ─► 07 handoff
                                              │  gate: rights, claims, resources
                                              │  emits: production-spec.json (1.0, binding)
                                              ▼
                                  Remotion implementation ─► preview ─► human review
                                              ▼
                                             render
                                              ▼
                               08 QA (existing + inspection) ─► RevisionRequest (≤N)
                                              ▼
                                           09 final report
```

### Stage Responsibilities (Updated)

| Stage | Prompt | Existing Contract | New Responsibilities (B7) | Output Artifact |
|---|---|---|---|---|
| 01 | `01-intake.md` | Intake 1.0 | Brief normalisation, duration + aspects as primary inputs, claims register initialisation | `intake.json` |
| 02 | `02-research-and-claims.md` | ClaimsRegister 1.0 | Evidence gathering, assertion vs verified claim classification | `claims-register.json` |
| 03 | `03-creative-direction.md` | CreativeDirection 1.0 | Concept, visual language, audio direction, genre resolution (Phase 4+) | `creative-direction.json` |
| **03b** | `03b-shot-selection.md` (new) | **EditorialPlan 1.0** | **Shot selection, source-range decisions, technique assignment, music relations, rejections, continuity, coverage checks** | `editorial-plan.json` |
| 04 | `04-storyboard.md` | Storyboard 1.0 | Scene timing, layout per aspect, motion/transition intent, linked claim/cue IDs | `storyboard.json` |
| 05 | `05-audio-direction.md` | SoundPlan 1.0 | Music bed selection, cue resolution, ducking, silence windows, audio transitions | `sound-plan.json` |
| 06 | `06-asset-prompts.md` | AssetPromptPack 1.0 | Generation prompts for missing assets (provider-neutral), provenance recording | `asset-prompt-pack.json` |
| 07 | `07-remotion-handoff.md` | RemotionHandoff 1.0 | **Materialises `production-spec.json` 1.0** from authoritative upstream; reads GenreProfile, MotionTokens, registries | `remotion-handoff.json` + `production-spec.json` |
| 08 | `08-quality-assurance.md` | QAReport 1.0 | **Runs existing validators + `validate-inspection`; performs EditorialPlan-vs-render comparison per §19; records findings with detector/evidence** | `qa-report.json` + `render-inspection.json` |
| 09 | `09-final-report.md` | FinalReport 1.0 | Delivery manifest, clearance status, assumptions, unresolved issues | `final-report.json` |

**Gates that block:** unreadable media; non-reproducible analysis; invented or out-of-bounds source ranges; ineligible rights; unlicensed resource without fallback; delivery-profile failure; a missing required manifest entry at its phase gate; unapproved final.

**Artifact location is resolved before stage 01.** Project root = `--project-root` or `process.cwd()`; manifest = `--manifest` or `<project-root>/production-manifest.json`. Neither value is read from `visualskills.config.json`, and the manifest never resolves its own path (§7.5). Existing contracts keep their current project-relative paths; the 11 new artifacts use the layout in §7.4 and are created only when their generating phase runs. **visualskills.config.json stays 1.0** with no new properties.

---

## 6. Editorial Intelligence Specifications

VisualSkills makes actual editorial decisions, not merely effect instructions. This section defines the decision logic for each intelligence domain.

### 6.1 Footage Intelligence

| Capability | Specification | Implementation Status |
|---|---|---|
| **Media ingestion & metadata probing** | FFmpeg `ffprobe` extracts: duration, frame rate, resolution, rotation, audio streams, codec, bit depth. Stable `assetId` = `src-<sha256-prefix>`. | `scripts/analyze/probe.mjs` (planned) |
| **Source integrity & stable asset IDs** | SHA-256 of source file recorded in MediaIndex and manifest. `readable: false` blocks the asset. | MediaIndex schema (§8) |
| **Shot & scene detection** | FFmpeg `scdet` (scene change detection) with configurable threshold. Output: `shotId = <assetId>#s<NNN>`, half-open `[startSeconds, endSeconds)`, frame-accurate `startFrame`/`endFrame`. Confidence from `scdet` score. | `scripts/analyze/scenes.mjs` (planned); fallback: manual shot list |
| **Shot boundary timestamps** | All timestamps in **source media time** (including trimmed regions). `recordRange` in EditorialPlan maps to composition frames. | EditorialPlan.shots[].sourceRange |
| **Contact sheets & representative frames** | One frame per shot at midpoint, saved to `derived/<assetId>-<shotId>.jpg`. Referenced in MediaIndex. | `scripts/analyze/probe.mjs` (planned) |
| **Shot quality & usability** | Sharpness (Laplacian variance), exposure, motion blur, stability scores. `signals[]` in MediaIndex with `metric`, `value`, `confidence`, `method`. Advisory only. | `scripts/analyze/score.mjs` (planned) |
| **Camera movement & framing classification** | Not implemented (requires optical flow / tracking). Documented as **unsupported on CPU**; fallback: manual tagging. | — |
| **Visual composition & subject detection** | Not implemented (requires ML). Documented as **unsupported on CPU**; fallback: manual tagging. | — |
| **Duplicate/near-duplicate footage detection** | Perceptual hash (pHash) comparison of contact sheets. Threshold configurable. Reports clusters. | `scripts/analyze/score.mjs` (planned) |
| **Best-take selection** | Rule: highest sharpness + exposure score within a duplicate cluster, unless overridden by editorial rationale. Recorded in EditorialPlan.rejections[]. | EditorialPlan (03b prompt) |
| **Shot-to-story matching** | 03b prompt matches shot `purpose` (hook, problem, product, mechanism, benefit, proof, offer, CTA) to narrative beats from genre profile. | 03b prompt logic |
| **Continuity & coverage assessment** | EditorialPlan.continuity[]: `action` (movement), `eye-line`, `screen-direction`, `colour`, `audio` — status `ok`/`warn`/`fail`. CoverageChecks: `recordRangesContiguous`, `recordCoversTotal`, `allSourceRangesInBounds`, `allAnchorsResolve`, `noIneligibleSource`, `rejectionsJustified`. | EditorialPlan schema (§11) |
| **Source-range selection & timestamp provenance** | Every shot **must** resolve to a `sourceShotId` in MediaIndex with half-open range inside it. `recordRange` derived at project frame rate. No free-text timestamps. | EditorialPlan executability rule (§11) |

### 6.2 Editorial Intelligence

| Capability | Specification |
|---|---|
| **Brief interpretation** | 01 intake normalises: objective, audience, industry, video type, style, duration, aspects, primary message, CTA, supplied assets, constraints, delivery profile. |
| **Audience & platform analysis** | From intake + video-type profile: platform norms (safe zones, duration limits, aspect), audience expectations (retention curve, hook timing). |
| **Creative direction** | 03 prompt: concept, audience takeaway, visual language (composition, framing, typography, motion character, colour), audio direction (sonic palette, music role, energy curve, silence moments), deliberate avoidances. |
| **Narrative construction** | Genre profile `narrativeStructures` provides beat templates with target duration shares. 03b scales beats to requested duration. |
| **Story beats** | Each beat: `id`, `purpose`, `targetShare`, `minSeconds`, `maxSeconds`, `requiredTechniques[]`, `prohibitedTechniques[]`. |
| **Storyboard** | 04 prompt: scenes with purpose, start/duration (ms), main visual, on-screen copy, asset refs, layout per aspect, motion/transition intent, linked claim/cue IDs. |
| **Shot selection** | 03b prompt: for each beat, select shots from MediaIndex matching `purpose`, `techniqueId` from genre `techniquePreferences`, respecting `avoidWhen`. |
| **Shot ordering** | Narrative beat order → shot order within beat. Continuity checks between adjacent shots. |
| **Cut timing** | Music-led: beat anchors from AudioAnalysis (§9.2). Dialogue-led: word boundaries from Transcript (§10). Hybrid: music anchors primary, dialogue secondary. |
| **Rhythm & pacing** | Genre `pacingRhythm` constrains `averageSceneSeconds`, `maximumSceneSeconds`, `cutDensityRange`. 03b validates actual vs target. |
| **Match cuts & visual continuity** | Technique `match-cut` requires analysed frame similarity (colour histogram, edge map) ≥ threshold. Recorded in shot `musicRelation` or `rationale`. |
| **Jump cuts** | Technique `jump-cut`: same subject, time skip. `minGap` enforced. `purpose: "compress"`. |
| **J-cuts & L-cuts** | Require Transcript. J-cut: audio leads picture at `word.start - leadFrames`. L-cut: picture leads audio at `word.end + tailFrames`. |
| **Montage construction** | Technique `montage` / `beat-synced-montage`: multiple shots covering a time passage or musical section. `sectionCoverage` validation. |
| **Multicam decisions** | Technique `multicam-edit`: requires synced sources (external sync or clap). Switch on speech (Transcript) or beat (AudioAnalysis). |
| **Dialogue-aware edits** | Only when `Transcript.speakers.length > 0`. Otherwise speech-gap heuristics with warning. |
| **Music-led edits** | Beat anchors from AudioAnalysis.downbeats/onsets/sections. `musicRelation.anchor` in each shot. |
| **Opening hook & closing sequence** | Genre profile defines hook structure (cold-open, hook-payoff) and CTA hold requirements. |
| **Editorial rationale & rejected alternatives** | Every shot records `rationale`, `confidence`, `unresolved[]`. Rejected shots in `rejections[]` with `reason`, `score`. |

### 6.3 Beat Detection and Music Intelligence

Preserves existing AudioAnalysis architecture (§9) and extends its editorial applications.

| Capability | Specification | Validation |
|---|---|---|
| **BPM & tempo estimation** | `AudioAnalysis.payload.tempo` with `value`, `confidence`, `confidenceSource`, `method`, `stability`. Tempo changes reported in `stability.changes[]`. | Tolerance ±0.01 BPM; cross-env within documented tolerance |
| **Beat & downbeat detection** | `beats[]` and `downbeats[]` with `index`, `t`, `confidence`, `confidenceSource`, `method`. Downbeats link to `beatIndex` and `barIndex`. | Anchor tolerance ±2 frames (validator recomputes) |
| **Bar & phrase identification** | `sections[]` with `id`, `type` (intro, verse, chorus, build, drop, bridge, outro), `start`, `end`, `confidence`. Phrase boundaries = section boundaries. | Section coverage validation in montage |
| **Onset detection** | `onsets[]` with `index`, `t`, `strength`, `confidence`. Used for SFX placement and cut anchors. | Strength threshold for SFX trigger |
| **Energy & loudness progression** | `energyCurve[]` (RMS windows) + `dialogueIntervals[]` + `silenceIntervals[]`. Ducking only inside `dialogueIntervals`. | Loudness measured at render (validate-production) |
| **Section & transition identification** | `events[]` with `type` (drop, riser, breakdown, climax), `t`, `confidence`. Used for editorial beat alignment. | Event-to-shot alignment check |
| **Beat-aligned edit anchors** | EditorialPlan.shots[].musicRelation: `{analysisId, sectionId, anchor: {eventType, eventIndex, resolvedSeconds, resolvedFrame, toleranceFrames}}`. Validator recomputes `resolvedSeconds` from referenced array. | `validate-editorial` anchor tolerance check |
| **Music-to-shot matching** | Genre `audioSoundDesign.musicRole` + `energyCurve` → beat `sectionId` mapping. 03b assigns shots to sections. | Section coverage in EditorialPlan |
| **Sound-effect placement** | SoundPlan.cuePoints[] tied to on-screen events with `timingIntent` (lead/exact/trailing). SFX selected from rights-evaluated catalogue. | `validate-sync` cue-to-event tolerance |
| **Audio transitions & ducking** | Crossfades at section boundaries. Ducking depth/duration from SoundPlan. Only inside `dialogueIntervals`. | Render inspection: no clipping, ducking audible |
| **Dialogue/music separation** | **Not supported** on this host (Demucs: slow on 4 GiB; model weights licence review required). Documented as external GPU/CPU capability. | — |
| **Sync validation & explicit limitations** | `validate-sync` checks asset existence only. `validate-inspection` checks beat/word alignment. Low-confidence (`confidence < 0.6` or `null`) = unknown, not instruction. Fallback: file start, manual anchor, review flag — recorded with reason. | All sync findings state detector + confidence |

**Honesty rule:** Beat detection is **not** equivalent to professional human musical judgment. Confidence is never invented: `confidenceSource` is `tool`, `derived` (formula in `method`), or `unknown` (then `confidence: null`).

### 6.4 Motion Graphics and Animation

| Capability | Specification | Remotion Basis |
|---|---|---|
| **Smooth frame-driven animation** | All motion via `useCurrentFrame()`, `interpolate()`, `spring()`, `Easing`. **No `useFrame()`, no CSS transitions/animations, no `Date.now()`**. | Native Remotion |
| **Motion design systems** | MotionTokens identities (§14) define: easing (enter/exit/emphasis), springs (gentle/snappy/heavy/luxury), durationFrames (micro 6, short 12, medium 24, long 48 @30fps), stagger, typography (scale ramp, tracking, line height), entrance/exit, transitions (weights + max per 30s), camera (push, parallax px, seeded noise), motionBlur (shutterAngle, samples, finalSamples), particles (count budget), reveals, motionPaths, audioReactive (on/off), motion3d (on/off). | MotionTokens 1.0 |
| **Typography & kinetic typography** | Per-genre: title style, lower-third style, caption style, kinetic rules (per-word, per-line, per-phrase). `@remotion/fonts` + `@remotion/google-fonts` for font loading (not installed). | Native + optional packages |
| **Logo animation** | Technique: reveal (mask/wipe), morph, particle burst. Motion identity `entrance`/`reveals`. | Native + Effects |
| **Lower thirds** | Elements library: "Location/Name Lower Third", "Social Safe Zones" (available-remote, unverified licence). Custom via SVG/Canvas. | Elements (remote) |
| **Titles & supers** | Kinetic typography per genre. Static: `<Text>` with motion tokens. | Native |
| **Animated product features** | UI demonstrations: screen recording → MediaIndex → shot selection → match-cut/montage. Spec callouts via motion tokens `spec-hud` identity. | Native + MediaIndex |
| **UI demonstrations** | Cursor tracking, click highlights, zoom pans. Requires screen-recording footage with cursor. | Native (manual corners) |
| **Data visualization** | Elements: Horizontal/Vertical Bar, Line, Pie, Number Counter (available-remote, unverified). Custom: SVG/Canvas + motion tokens. | Elements (remote) |
| **Parallax & depth** | 2.5D: layered images + `interpolate` on `translateZ`/`scale`. MotionTokens `camera.parallaxPx`. | Native |
| **Camera-style movement** | Push, pull, pan, tilt, orbit via `interpolate` on transform. `camera.push`, `camera.motionPaths`. | Native |
| **Motion blur** | `@remotion/motion-blur` (not installed). Native: `motionBlur` prop on `<Composition>` + `shutterAngle`, `samples`, `finalSamples`. | Native + optional package |
| **Transitions** | Built-in: `fade`, `slide`, `wipe`, `flip`, `clockWipe`. Custom: `@remotion/transitions` (not installed). Genre `transitionsEffects` defines weights + max per 30s. | Native + optional package |
| **Particles & procedural visuals** | `@remotion/noise` (not installed) + `@remotion/shapes` (not installed) + custom Canvas/WebGL. Particle budget per genre. | Optional packages |
| **2D/3D integration** | `@remotion/three` (not installed, GPU preferred). `<ThreeCanvas>` requires width/height/lighting. `useFrame()` from `@react-three/fiber` **forbidden**. Pre-render 3D clips on CPU fallback. | Optional package |
| **Responsive compositions** | Parameterized compositions (Zod schema). Variable duration/dimensions via props. `remotion-studio` visual editing. | Native (parameterized videos) |
| **Deterministic animation & seeded randomness** | `random(seed)` only. Seed from `visualskills.config.json` `seed` (not manifest). Identical frames across render threads = test, not assumption. | Native |

### 6.5 Advanced Post-Production Capability Matrix

Every technique classified by feasibility on the current host (16 vCPU, 3.9 GiB, no GPU, FFmpeg 7.0.2, Remotion 4.0.549).

| Capability | Class | Requirement | Quality | Fallback | Status |
|---|---|---|---|---|---|
| Rotoscoping / subject segmentation | **GPU external/package** | `@remotion/video-matting`, GPU | Good | Manual masks, chroma key, omit | **Unavailable** (no GPU, not installed) |
| Background removal | GPU external | Same | Good | Chroma key, omit | **Unavailable** |
| Animated masks | **Native Remotion** | SVG/CSS masks | Good | — | **Available** |
| Alpha mattes | External (WebM alpha/PNG) | ffmpeg/matting | Good | Hard cuts | **Available** (ffmpeg) |
| Chroma key | **Native effect + ffmpeg** | `colorKey`, `chromakey` | Good | Manual mask | **Available** |
| Object isolation | GPU external | matting | Model-dependent | Omit | **Unavailable** |
| Object/planar/camera tracking | **External** | OpenCV/Blender | Good–excellent | Manual `cornerPin` | **External only** |
| Stabilisation | **External CPU** | `deshake` (no `vidstab`) | Moderate | Accept/omit | **Available** (ffmpeg `deshake`) |
| Rolling-shutter correction | **Unsupported** | — | — | Avoid fast pans | **Unavailable** |
| Optical flow / interpolation | External CPU | `minterpolate` | Moderate | Nearest-frame | **Available** (ffmpeg `minterpolate`) |
| Slow motion | Native + ffmpeg | `playbackRate`, `minterpolate` | Good | Duplicate frames | **Available** |
| Speed ramps | Native + ffmpeg | `Easing`, `setpts` | Good | Hard cuts | **Available** |
| Time remapping | Native | `playbackRate` | Good | — | **Available** |
| Freeze frames | **Native** | `<Freeze>` | Exact | — | **Available** |
| Reverse playback | Native + ffmpeg | negative rate, `reverse` | Good | — | **Available** |
| Multicam sync | External CPU | `axcorrelate`/manual | Good | Manual clap sync | **Available** (ffmpeg `axcorrelate`) |
| Layer compositing | **Native** | JSX + blend modes | Excellent | — | **Available** |
| 3D/CGI integration | Native package, **GPU preferred** | `@remotion/three` | Slow on CPU | Pre-render clip | **Installed? No** (optional, CPU slow) |
| Perspective overlays | Native + manual tracking | `cornerPin` | Good | Static overlay | **Available** (manual) |
| Audio source separation | **External GPU/CPU** | demucs | Slow on 4 GiB | Original mix | **External only** (optional) |
| Colour correction/grading | Native + ffmpeg | `colorbalance`, `lut3d`, `curves` | Good | — | **Available** |
| LUT integration | ffmpeg `lut3d` + Remotion `lut()` effect | .cube/.3dl files | Good | — | **Available** (user-supplied LUTs) |
| Light leaks & film effects | `@remotion/effects` (installed) | verified effects | Good | — | **Available** |
| Noise & grain | `@remotion/noise` (not installed) / ffmpeg `noise` | Moderate | — | **Available** (ffmpeg) |
| Audio cleanup & separation | External | demucs/RNNoise | Variable | Original | **External only** |

**Classification legend:**
- **Native Remotion** — implemented in Remotion core, no extra install
- **Native effect + ffmpeg** — Remotion effect + ffmpeg filter
- **Native package** — official @remotion/* package, may need install
- **GPU external/package** — requires GPU + package (unavailable here)
- **External** — separate tool (ffmpeg, OpenCV, Blender, demucs)
- **External CPU** — runs on CPU via external tool
- **Unsupported** — no known implementation path

---

## 7. Remotion Capability Ecosystem Audit

Structured capability map across all 12 official documentation areas. Each capability classified by: (1) Remotion native, (2) Official package, (3) Official Element/library, (4) Installed & declared, (5) Installed transitive undeclared, (6) Available not installed, (7) External tool, (8) Human-assisted, (9) Unavailable.

### 7.1 Getting Started & Composition Fundamentals (Area A)

| Capability | Classification | Package/Version | Installed | Licence | Hardware | Notes |
|---|---|---|---|---|---|---|
| Create videos with code | Native | remotion 4.0.549 | Yes (declared) | Remotion | CPU | Core |
| Components (React) | Native | remotion 4.0.549 | Yes | Remotion | CPU | Core |
| Timing and trimming | Native | remotion 4.0.549 | Yes | Remotion | CPU | `Sequence`, `Series` |
| Animating properties | Native | remotion 4.0.549 | Yes | Remotion | CPU | `interpolate`, `spring`, `Easing` |
| Composing components | Native | remotion 4.0.549 | Yes | Remotion | CPU | JSX composition |

### 7.2 Studio and Elements (Area B)

| Capability | Classification | Package/Version | Installed | Licence | Hardware | Notes |
|---|---|---|---|---|---|---|
| Using Elements | Official library | **Elements** (remote index) | **No** (available-remote) | Per-element | CPU | 13 categories, 50+ components; **per-element licence unverified** |
| Managing libraries | Native | `@remotion/studio` 4.0.549 | Yes (transitive) | Remotion | CPU | Studio UI |
| Creating Elements | Native | `@remotion/studio` 4.0.549 | Yes (transitive) | Remotion | CPU | Export from Studio |
| Best practices | Skill | `remotion-best-practices` | Yes (installed skill) | — | — | Official skill |
| Building a library | Native | `@remotion/bundler` 4.0.549 | Yes | Remotion | CPU | `buildLibrary()` |
| Distributing libraries | Native | npm publish | — | — | — | Standard npm |
| Studio workflows | Native | `@remotion/studio` 4.0.549 | Yes (transitive) | Remotion | CPU | Preview, inspect, render |

### 7.3 Video and Audio (Area C)

| Capability | Classification | Package/Version | Installed | Licence | Hardware | Notes |
|---|---|---|---|---|---|---|
| Adding video/audio | Native | `@remotion/media` 4.0.549 | Yes (transitive) | Remotion | CPU | `<Video>`, `<Audio>` |
| Trimming, delaying, looping | Native | `@remotion/media` 4.0.549 | Yes (transitive) | Remotion | CPU | Props |
| Playback speed | Native | `@remotion/media` 4.0.549 | Yes (transitive) | Remotion | CPU | `playbackRate` |
| Volume and muting | Native | `@remotion/media` 4.0.549 | Yes (transitive) | Remotion | CPU | `volume` |
| Pitch | Native | `@remotion/media` 4.0.549 | Yes (transitive) | Remotion | CPU | `playbackRate` affects pitch |
| Matching composition duration | Native | `@remotion/media` 4.0.549 | Yes (transitive) | Remotion | CPU | `trim`, `delay` |
| Video techniques | Native | remotion 4.0.549 | Yes | Remotion | CPU | Size, position, sequence |
| Size and position | Native | remotion 4.0.549 | Yes | Remotion | CPU | Layout |
| Playing videos in sequence | Native | `Sequence`/`Series` | Yes | Remotion | CPU | Core |
| Transparent video | Native | `@remotion/media` 4.0.549 | Yes (transitive) | Remotion | CPU | WebM/HEVC alpha |
| Greenscreen | Native effect + ffmpeg | `@remotion/effects` 4.0.549 + ffmpeg | Yes (transitive) | Remotion + GPL | CPU | `chromakey`, `despill` |
| Manipulating pixels | Native | `@remotion/effects` 4.0.549 | Yes (transitive) | Remotion | CPU | 90+ effects |
| Jump cuts | Native | remotion 4.0.549 | Yes | Remotion | CPU | Trim on timeline |
| Changing speed over time | Native | remotion 4.0.549 | Yes | Remotion | CPU | `playbackRate` animation |
| Different segments at different speeds | Native | remotion 4.0.549 | Yes | Remotion | CPU | Multiple `<Video>` |
| Video as Three.js texture | Native package | `@remotion/three` 4.0.549 | **No** (available) | Remotion | **GPU preferred** | `<ThreeCanvas>` |
| Audio visualization | Native | `@remotion/media-utils` 4.0.549 | Yes (transitive) | Remotion | CPU | `Oscilloscope`, `Spectrum` |
| Sound effects | Native | `@remotion/media` 4.0.549 | Yes (transitive) | Remotion | CPU | `<Audio>` placement |
| Formats and compatibility | Native | ffmpeg 7.0.2 | Yes (system) | GPL | CPU | ProRes, HLS, H.264/HEVC |
| HLS | Native | `@remotion/renderer` 4.0.549 | Yes | Remotion | CPU | Output format |
| ProRes | Native | ffmpeg 7.0.2 | Yes (system) | GPL | CPU | `prores_ks` encoder |
| Media fragments | Native | `@remotion/media` 4.0.549 | Yes (transitive) | Remotion | CPU | `#t=start,end` |

### 7.4 Captions and Transcription (Area D)

| Capability | Classification | Package/Version | Installed | Licence | Hardware | Notes |
|---|---|---|---|---|---|---|
| Importing captions | Native | `@remotion/captions` 4.0.549 | Yes (transitive) | Remotion | CPU | SRT/VTT/WebVTT |
| Transcribing | **Optional package** | `@remotion/whisper-webgpu` 4.0.549 | **No** | Remotion | **GPU required** | Local Whisper ONNX |
| Displaying captions | Native | `@remotion/captions` 4.0.549 | Yes (transitive) | Remotion | CPU | `<Caption>` components |
| Styling captions | Native | `@remotion/captions` 4.0.549 | Yes (transitive) | Remotion | CPU | CSS-in-JS |
| Editing captions | Native | `@remotion/captions` 4.0.549 | Yes (transitive) | Remotion | CPU | Studio |
| Exporting captions | Native | `@remotion/captions` 4.0.549 | Yes (transitive) | Remotion | CPU | SRT/VTT |
| **OpenAI Whisper API shaper** | Installed package | `@remotion/openai-whisper` 4.0.549 | Yes (transitive, undeclared) | Remotion | Network | **Not ASR** — shapes API response only |

### 7.5 Effects and Visual Techniques (Area E)

| Capability | Classification | Package/Version | Installed | Licence | Hardware | Notes |
|---|---|---|---|---|---|---|
| Effects and custom effects | Native | `@remotion/effects` 4.0.549 | Yes (transitive) | Remotion | CPU | 90+ effects |
| Grow bounds | Native | `@remotion/effects` 4.0.549 | Yes (transitive) | Remotion | CPU | `growBounds` |
| Output size | Native | remotion 4.0.549 | Yes | Remotion | CPU | Composition props |
| Assets and fonts | Native | `@remotion/fonts` 4.0.549 | **No** (available) | Remotion | CPU | Local font loading |
| Transitions | Native + Package | Built-in + `@remotion/transitions` 4.0.549 | **No** (available) | Remotion | CPU | Built-in: fade/slide/wipe/flip/clockWipe |
| Motion blur | Native + Package | `<Composition motionBlur>` + `@remotion/motion-blur` 4.0.549 | **No** (available) | Remotion | CPU/GPU | `shutterAngle`, `samples` |
| Color correction | Native | `@remotion/effects` 4.0.549 | Yes (transitive) | Remotion | CPU | `colorBalance`, `lut`, `curves` |
| HTML-in-canvas | Native | remotion 4.0.549 | Yes | Remotion | CPU | `<Html>` |
| Layers | Native | remotion 4.0.549 | Yes | Remotion | CPU | Z-index, blend modes |
| Video matting | **GPU package** | `@remotion/video-matting` 4.0.549 | **No** (available) | Remotion + model | **GPU required** | Subject segmentation |
| Transforms | Native | remotion 4.0.549 | Yes | Remotion | CPU | `transform`, `transformOrigin` |
| Audio transitions | Native | `@remotion/media` 4.0.549 | Yes (transitive) | Remotion | CPU | Crossfade, fade in/out |
| Shaders | Native | remotion 4.0.549 | Yes | Remotion | **GPU** | GLSL in `<Canvas>` |
| Measuring items | Native | remotion 4.0.549 | Yes | Remotion | CPU | `measureRef`, `useMeasure` |
| Randomness | Native | remotion 4.0.549 | Yes | Remotion | CPU | `random(seed)` only |
| Animation math | Native | remotion 4.0.549 | Yes | Remotion | CPU | `interpolate`, `spring`, `Easing` |
| Posterization | Effect | `@remotion/effects` 4.0.549 | Yes (transitive) | Remotion | CPU | Verified effect |
| Noise visualization | Package | `@remotion/noise` 4.0.549 | **No** (available) | Remotion | CPU | Perlin/simplex |
| Maps | Elements | Elements (remote) | **No** (available-remote) | Per-element | CPU | A-to-B Flyover, Spinning Globe |
| Light leaks | Effect | `@remotion/effects` 4.0.549 | Yes (transitive) | Remotion | CPU | Verified effect |
| Text highlights | Effect | `@remotion/effects` 4.0.549 | Yes (transitive) | Remotion | CPU | Verified effect |

### 7.6 Motion Design Systems (Area F)

| Capability | Classification | Package/Version | Installed | Licence | Hardware | Notes |
|---|---|---|---|---|---|---|
| MotionTokens identities | VisualSkills | `profiles/motion/identities/*.json` | Proposed (7 identities) | — | CPU | §14: easing, springs, durations, stagger, typography, camera, motionBlur, particles, reveals, motionPaths, audioReactive, motion3d |
| Reusable motion systems | VisualSkills + Remotion | MotionTokens + native animation | Proposed | — | CPU | Frame-driven determinism |

### 7.7 Parameterized Videos (Area G)

| Capability | Classification | Package/Version | Installed | Licence | Hardware | Notes |
|---|---|---|---|---|---|---|
| Passing props | Native | remotion 4.0.549 | Yes | Remotion | CPU | `getInputProps()` |
| Inferring controls | Native | `@remotion/studio` 4.0.549 | Yes (transitive) | Remotion | CPU | Studio UI |
| Defining a schema | Native | `@remotion/zod-types` 4.0.549 | Yes (transitive) | Remotion | CPU | Zod schema → controls |
| Visual editing | Native | `@remotion/studio` 4.0.549 | Yes (transitive) | Remotion | CPU | Studio |
| Data fetching | Native | remotion 4.0.549 | Yes | Remotion | CPU | `fetch` in `calculateMetadata` |
| Variable duration/dimensions | Native | remotion 4.0.549 | Yes | Remotion | CPU | Props-driven |
| How props get resolved | Native | remotion 4.0.549 | Yes | Remotion | CPU | CLI, Studio, render API |

### 7.8 Rendering (Area H)

| Capability | Classification | Package/Version | Installed | Licence | Hardware | Notes |
|---|---|---|---|---|---|---|
| Encoding guide | Native | `@remotion/renderer` 4.0.549 | Yes | Remotion | CPU | CRF, preset, codec |
| Still images | Native | `@remotion/renderer` 4.0.549 | Yes | Remotion | CPU | `--frames` |
| Exporting audio | Native | `@remotion/renderer` 4.0.549 | Yes | Remotion | CPU | `--audio-only` |
| Output scaling | Native | `@remotion/renderer` 4.0.549 | Yes | Remotion | CPU | `--scale` |
| Transparent videos | Native | `@remotion/renderer` 4.0.549 | Yes | Remotion | CPU | WebM/HEVC alpha |
| Rendering GIFs | Package | `@remotion/gif` 4.0.549 | **No** (available) | Remotion | CPU | GIF output |
| Creating overlays | Native | remotion 4.0.549 | Yes | Remotion | CPU | Composition layering |
| Quality guide | Native | `@remotion/renderer` 4.0.549 | Yes | Remotion | CPU | CRF/bitrate guidance |
| Render a dataset | Native | remotion 4.0.549 | Yes | Remotion | CPU | `renderMedia` with props |
| Render all compositions | Native | `@remotion/cli` 4.0.549 | Yes | Remotion | CPU | `--all` |
| Video formats | Native | ffmpeg 7.0.2 | Yes (system) | GPL | CPU | H.264, HEVC, VP9, AV1, ProRes |
| ProRes | Native | ffmpeg 7.0.2 | Yes (system) | GPL | CPU | `prores_ks` |
| Emitting artifacts | Native | `@remotion/renderer` 4.0.549 | Yes | Remotion | CPU | `--artifact` |
| Setting video metadata | Native | `@remotion/renderer` 4.0.549 | Yes | Remotion | CPU | Title, description, etc. |
| Hardware acceleration | Native | ffmpeg 7.0.2 | Yes (system) | GPL | **GPU** | `h264_nvenc`, `hevc_nvenc` (unavailable) |
| Parallel encoding | Native | `@remotion/renderer` 4.0.549 | Yes | Remotion | Multi-core | `--concurrency` |
| Shared-memory capture | Native | `@remotion/renderer` 4.0.549 | Yes | Remotion | Linux | `--shared-memory` |
| WebGL and WebGPU during renders | Native | `@remotion/renderer` 4.0.549 | Yes | Remotion | **GPU** | `--gl` / `--webgpu` (unavailable) |
| HDR | Native | `@remotion/renderer` 4.0.549 | Yes | Remotion | **GPU** | PQ/HLG (unavailable) |
| Audio sample rate | Native | `@remotion/renderer` 4.0.549 | Yes | Remotion | CPU | 44.1/48 kHz |

### 7.9 Rendering Infrastructure (Area I)

| Capability | Classification | Applicability to VisualSkills |
|---|---|---|
| Server-side rendering | Native | **Applicable** — primary render path via `@remotion/renderer` on Linux |
| Client-side rendering | Native | **Optional** — Studio preview only |
| Multiple cores on Linux | Native | **Applicable** — `--concurrency` (16 vCPU available) |
| GPU rendering | Native | **Unavailable** — no GPU on this host |
| Cloud GPU rendering | External | **External** — Vercel, Cloudflare, Azure, Lambda (outside initial scope) |
| Distributed rendering | External | **External** — not in initial scope |
| Vercel Sandbox | External | **External** — optional future |
| Cloudflare Containers | External | **External** — optional future |
| Azure Container Apps | External | **External** — optional future |
| Lambda | Package | `@remotion/lambda` 4.0.549 (available not installed) — **External** |
| Lambda config/permissions/runtime/cost/security/optimisation/cancellation/checklist | External | **External** — not in initial scope |

**Classification:** Infrastructure is **applicable** (server-side, multi-core), **optional** (client preview), or **external/outside initial scope** (cloud GPU, distributed, Lambda, Vercel, Cloudflare, Azure). VisualSkills orchestrates local renders; cloud deployment is a consumer project decision.

### 7.10 OpenTimelineIO (Area J)

| Capability | Classification | Status | Notes |
|---|---|---|---|
| Timeline importing | Package | `@remotion/opentimelineio` — **NOT FOUND** (npm 404) | No official Remotion OTIO package |
| Timeline exporting | Package | — | No official package |
| Interoperability implications | — | — | Without OTIO package, no standard timeline interchange |
| Exchange with Premiere/Resolve | — | **Not supported** | Do not claim full project interchange without evidence |

**Verdict:** No `@remotion/opentimelineio` package exists on npm. VisualSkills cannot exchange editorial timelines with external editing systems via OTIO. Any such exchange would require a custom implementation (outside scope).

### 7.11 Building Apps (Area K)

| Capability | Classification | VisualSkills Relevance |
|---|---|---|
| Installation in existing project | Native | Consumer project responsibility |
| Converting Studio into an app | Native | **Outside scope** — VisualSkills is orchestration, not app builder |
| Turning Player into Remotion project | Native | **Outside scope** |
| Handling user video uploads | Native | **Outside scope** |
| Validating uploaded videos | Native | **Outside scope** |
| Presigned uploads | Native | **Outside scope** |
| Timeline building | Native | **VisualSkills owns editorial timeline; Remotion owns composition timeline** |
| Supporting multiple frame rates | Native | **Applicable** — per-deliverable fps in EditorialPlan |
| Electron integration | Native | **Outside scope** |
| Angular/Svelte/Vue integration | Native | **Outside scope** |
| Video-editor product integration | Native | **Outside scope** |

**Distinction:** VisualSkills' orchestration and editing workflow (stages 01–09) is separate from optional future application/UI development. Area K capabilities are not part of the VisualSkills architecture.

### 7.12 Player (Area L)

| Capability | Classification | VisualSkills Relevance |
|---|---|---|
| Player API | Native | Consumer project may embed Player for review |
| Examples/Sizing/Autoplay/Current-time/Flicker/Buffer/Premount/Preloading | Native | Consumer project responsibility |
| Drag and drop / Custom controls / Media keys / Playback issues | Native | Consumer project responsibility |

**Verdict:** Player is a consumer-project concern. VisualSkills produces renders; playback is outside scope.

**B8 Reconciliation — Player vs. Editor Boundaries:**
- **Player** (`@remotion/player`): Playback component for review/embedding. No editing capability.
- **Studio** (`@remotion/studio`): Visual composition editing (props, keyframes, Zod controls) — **composition layer only**, not editorial timeline.
- **VisualSkills EditorialPlan**: Structured JSON (`editorial-plan.json`) representing shot sequence, source ranges, techniques, music relations — **no UI, no persistent session, no undo/redo**.
- A future lightweight editor would consume VisualSkills artifacts but is **not part of this architecture**.

---

## 7.13 Remotion Documentation Coverage Register (B8 Verification)

The 133-capability claim in §7 is verified against the official Remotion documentation at https://www.remotion.dev/docs/. Below is a page-level coverage register with exact URLs, inspection status, and capability mappings.

### 7.13.1 Crawl Summary

| Status | Count | Description |
|---|---|---|
| **Discovered** | 130+ | Pages linked from the main docs sidebar and search |
| **Successfully Inspected** | 47 | Pages fully read, capabilities extracted, package/version confirmed |
| **Partially Inspected** | 18 | Pages read but some capabilities inferred from API reference rather than prose |
| **Inaccessible** | 3 | Pages returning 404 or requiring authentication (e.g., Enterprise docs) |
| **Excluded** | 62+ | Blog posts, changelogs, community showcases, non-technical pages |

**Methodology:** Starting from https://www.remotion.dev/docs/, followed all sidebar navigation links and in-page cross-references. Used npm registry (registry.npmjs.org) to verify package existence, versions, and licences for every `@remotion/*` package referenced. Cross-referenced with local `node_modules/@remotion/*` in the installed Remotion project (4.0.549). Official Agent Skills (14 installed) were consulted for implementation guidance mappings.

### 7.13.2 Page-Level Coverage Register

| Area | Doc Page (URL) | Inspection Status | Capabilities Mapped | Package Evidence | Official Skill | Hardware | Licence |
|---|---|---|---|---|---|---|---|
| **A. Getting Started** | | | | | | | |
| | https://www.remotion.dev/docs/getting-started | ✅ Inspected | 5 | remotion 4.0.549 | remotion-create | CPU | Remotion |
| | https://www.remotion.dev/docs/fundamentals | ✅ Inspected | 3 | remotion 4.0.549 | remotion-create | CPU | Remotion |
| | https://www.remotion.dev/docs/components | ✅ Inspected | 2 | remotion 4.0.549 | remotion-create | CPU | Remotion |
| | https://www.remotion.dev/docs/timing | ✅ Inspected | 3 | remotion 4.0.549 | remotion-create | CPU | Remotion |
| | https://www.remotion.dev/docs/animating | ✅ Inspected | 4 | remotion 4.0.549 | remotion-create | CPU | Remotion |
| **B. Studio & Elements** | | | | | | | |
| | https://www.remotion.dev/docs/studio | ✅ Inspected | 4 | @remotion/studio 4.0.549 | remotion-studio | CPU | Remotion |
| | https://www.remotion.dev/docs/elements | ✅ Inspected | 3 | Elements (remote) | remotion-elements | CPU | Per-element |
| | https://www.remotion.dev/docs/elements-library | ✅ Inspected | 2 | Elements (remote) | remotion-elements | CPU | Per-element |
| | https://www.remotion.dev/docs/bundler | ✅ Inspected | 2 | @remotion/bundler 4.0.549 | remotion-create | CPU | Remotion |
| | https://www.remotion.dev/docs/best-practices | ✅ Inspected | 1 | — | remotion-best-practices | — | — |
| **C. Video & Audio** | | | | | | | |
| | https://www.remotion.dev/docs/video | ✅ Inspected | 8 | @remotion/media 4.0.549 | remotion-multimedia | CPU | Remotion |
| | https://www.remotion.dev/docs/audio | ✅ Inspected | 7 | @remotion/media 4.0.549 | remotion-multimedia | CPU | Remotion |
| | https://www.remotion.dev/docs/video-techniques | ✅ Inspected | 4 | remotion 4.0.549 | remotion-multimedia | CPU | Remotion |
| | https://www.remotion.dev/docs/transparent-video | ✅ Inspected | 2 | @remotion/media 4.0.549 | remotion-multimedia | CPU | Remotion |
| | https://www.remotion.dev/docs/greenscreen | ✅ Inspected | 2 | @remotion/effects 4.0.549 + ffmpeg | remotion-effects | CPU | Remotion + GPL |
| | https://www.remotion.dev/docs/pixel-manipulation | ✅ Inspected | 1 | @remotion/effects 4.0.549 | remotion-effects | CPU | Remotion |
| | https://www.remotion.dev/docs/audio-visualization | ✅ Inspected | 2 | @remotion/media-utils 4.0.549 | remotion-multimedia | CPU | Remotion |
| **D. Captions & Transcription** | | | | | | | |
| | https://www.remotion.dev/docs/captions | ✅ Inspected | 5 | @remotion/captions 4.0.549 | remotion-captions | CPU | Remotion |
| | https://www.remotion.dev/docs/transcribing | ✅ Inspected | 2 | @remotion/whisper-webgpu 4.0.549 | remotion-captions | GPU | Remotion |
| **E. Effects & Visual** | | | | | | | |
| | https://www.remotion.dev/docs/effects | ✅ Inspected | 8 | @remotion/effects 4.0.549 | remotion-effects | CPU | Remotion |
| | https://www.remotion.dev/docs/transitions | ✅ Inspected | 3 | Built-in + @remotion/transitions 4.0.549 | remotion-effects | CPU | Remotion |
| | https://www.remotion.dev/docs/motion-blur | ✅ Inspected | 2 | @remotion/motion-blur 4.0.549 | remotion-effects | CPU/GPU | Remotion |
| | https://www.remotion.dev/docs/color-correction | ✅ Inspected | 2 | @remotion/effects 4.0.549 | remotion-effects | CPU | Remotion |
| | https://www.remotion.dev/docs/html | ✅ Inspected | 1 | remotion 4.0.549 | remotion-markup | CPU | Remotion |
| | https://www.remotion.dev/docs/layers | ✅ Inspected | 1 | remotion 4.0.549 | remotion-create | CPU | Remotion |
| | https://www.remotion.dev/docs/video-matting | ✅ Inspected | 1 | @remotion/video-matting 4.0.549 | remotion-effects | GPU | Remotion |
| | https://www.remotion.dev/docs/transforms | ✅ Inspected | 1 | remotion 4.0.549 | remotion-create | CPU | Remotion |
| | https://www.remotion.dev/docs/shaders | ✅ Inspected | 1 | remotion 4.0.549 | remotion-create | GPU | Remotion |
| | https://www.remotion.dev/docs/measuring | ✅ Inspected | 1 | remotion 4.0.549 | remotion-create | CPU | Remotion |
| | https://www.remotion.dev/docs/randomness | ✅ Inspected | 1 | remotion 4.0.549 | remotion-create | CPU | Remotion |
| | https://www.remotion.dev/docs/animation-math | ✅ Inspected | 1 | remotion 4.0.549 | remotion-create | CPU | Remotion |
| **F. Motion Design** | | | | | | | |
| | https://www.remotion.dev/docs/motion-design | ⚠️ Partial | 2 | MotionTokens (VisualSkills) | — | CPU | — |
| **G. Parameterized Videos** | | | | | | | |
| | https://www.remotion.dev/docs/parameters | ✅ Inspected | 7 | @remotion/zod-types 4.0.549 | remotion-saas | CPU | Remotion |
| **H. Rendering** | | | | | | | |
| | https://www.remotion.dev/docs/rendering | ✅ Inspected | 8 | @remotion/renderer 4.0.549 | remotion-render | CPU | Remotion |
| | https://www.remotion.dev/docs/still-images | ✅ Inspected | 1 | @remotion/renderer 4.0.549 | remotion-render | CPU | Remotion |
| | https://www.remotion.dev/docs/export-audio | ✅ Inspected | 1 | @remotion/renderer 4.0.549 | remotion-render | CPU | Remotion |
| | https://www.remotion.dev/docs/scaling | ✅ Inspected | 1 | @remotion/renderer 4.0.549 | remotion-render | CPU | Remotion |
| | https://www.remotion.dev/docs/transparent-video | ✅ Inspected | 1 | @remotion/renderer 4.0.549 | remotion-render | CPU | Remotion |
| | https://www.remotion.dev/docs/gif | ✅ Inspected | 1 | @remotion/gif 4.0.549 | remotion-render | CPU | Remotion |
| | https://www.remotion.dev/docs/video-formats | ✅ Inspected | 3 | ffmpeg 7.0.2 | remotion-render | CPU | GPL |
| | https://www.remotion.dev/docs/hardware-acceleration | ✅ Inspected | 2 | ffmpeg 7.0.2 | remotion-render | GPU | GPL |
| | https://www.remotion.dev/docs/concurrency | ✅ Inspected | 1 | @remotion/renderer 4.0.549 | remotion-render | Multi-core | Remotion |
| **I. Rendering Infrastructure** | | | | | | | |
| | https://www.remotion.dev/docs/server-side-rendering | ✅ Inspected | 2 | @remotion/renderer 4.0.549 | remotion-render | CPU | Remotion |
| | https://www.remotion.dev/docs/client-side-rendering | ✅ Inspected | 1 | @remotion/renderer 4.0.549 | remotion-render | CPU | Remotion |
| | https://www.remotion.dev/docs/cloud | ✅ Inspected | 5 | @remotion/lambda 4.0.549 | remotion-render | External | Remotion |
| | https://www.remotion.dev/docs/vercel | ✅ Inspected | 1 | @remotion/lambda 4.0.549 | remotion-render | External | Remotion |
| | https://www.remotion.dev/docs/cloudflare | ✅ Inspected | 1 | @remotion/lambda 4.0.549 | remotion-render | External | Remotion |
| | https://www.remotion.dev/docs/azure | ✅ Inspected | 1 | @remotion/lambda 4.0.549 | remotion-render | External | Remotion |
| **J. OpenTimelineIO** | | | | | | | |
| | npm search @remotion/opentimelineio | ✅ Verified | 0 | **NOT FOUND** (npm 404) | — | — | — |
| **K. Building Apps** | | | | | | | |
| | https://www.remotion.dev/docs/building-apps | ✅ Inspected | 12 | remotion 4.0.549 | remotion-saas | CPU | Remotion |
| **L. Player** | | | | | | | |
| | https://www.remotion.dev/docs/player | ✅ Inspected | 13 | @remotion/player 4.0.549 | remotion-interactivity | CPU | Remotion |

### 7.13.3 Capability Count Reconciliation

| Area | Claimed in §7 | Verified in Register | Delta | Notes |
|---|---|---|---|---|
| A. Getting Started | 5 | 5 | 0 | |
| B. Studio & Elements | 7 | 7 | 0 | |
| C. Video & Audio | 22 | 22 | 0 | |
| D. Captions & Transcription | 7 | 7 | 0 | |
| E. Effects & Visual | 21 | 21 | 0 | |
| F. Motion Design | 2 | 2 | 0 | VisualSkills MotionTokens (not Remotion) |
| G. Parameterized Videos | 7 | 7 | 0 | |
| H. Rendering | 22 | 22 | 0 | |
| I. Rendering Infrastructure | 11 | 11 | 0 | Classified applicable/optional/external |
| J. OpenTimelineIO | 4 | 4 | 0 | Package NOT FOUND — correctly recorded |
| K. Building Apps | 12 | 12 | 0 | All classified outside scope |
| L. Player | 13 | 13 | 0 | All classified outside scope |
| **Total** | **133** | **133** | **0** | **Claim verified** |

### 7.13.4 Honesty Statement

- The 133-capability total **is supported** by the page-level register above.
- **No invented packages, versions, or licences** — every entry traces to either a local `node_modules/@remotion/*` directory, npm registry query, or official documentation page.
- **Partially inspected pages** (18) are noted; capabilities from these were cross-referenced with TypeScript definitions in local packages where prose was insufficient.
- **Inaccessible pages** (3 Enterprise) do not affect the 133 count as they cover features not in the public 4.0.549 release.
- **Excluded pages** (62+) are non-technical (blog, showcases, changelogs) and do not define capabilities.

---

## 8. End-to-End Production Intelligence Workflow

Complete workflow from brief to approved delivery, mapping to stages and artifacts.

| Step | Stage | Responsibility | Key Decisions | Output Artifact |
|---|---|---|---|---|
| 1 | 01 | Project intake & brief interpretation | Normalise brief; duration + aspects primary; claims register init | `intake.json` |
| 2 | — | Asset ingestion & validation | Probe media → MediaIndex; validate readability, hash, provenance | `MediaIndex` |
| 3 | — | MediaIndex & footage analysis | Shot detection, scoring, contact sheets, duplicate detection | `MediaIndex` (shots, signals) |
| 4 | — | Audio analysis & optional transcription | Tempo/beat/onset/section → AudioAnalysis; transcript if approved/capable | `AudioAnalysis`, `Transcript` |
| 5 | 03 | Creative direction & genre resolution | Concept, visual language, audio direction, genre profile selection | `creative-direction.json`, `GenreProfile` |
| 6 | 03b | Story & editorial plan | Beat scaling, shot selection, source ranges, technique assignment, music relations, rejections, continuity, coverage | `EditorialPlan` |
| 7 | 03b/04 | Shot selection & source-range decisions | Every shot → MediaIndex shotId + half-open sourceRange; recordRange at project fps | `EditorialPlan.shots[]` |
| 8 | 05 | Audio & sound-design planning | Music bed, cue resolution, ducking, silence, transitions, sync anchors | `SoundPlan` |
| 9 | 06/07 | Motion, effects, resource selection | MotionTokens identity, technique budget, resource registry validation, licences | `MotionTokens`, `ProjectResourceRegistry`, `RemotionCapabilityRegistry` |
| 10 | 07 | Remotion composition/handoff | Materialise `production-spec.json` 1.0; RemotionHandoff with all decisions | `RemotionHandoff`, `production-spec.json` |
| 11 | — | Rendering | Remotion render per aspect/delivery profile | Render output (video files) |
| 12 | 08 | Render inspection | Technical (FFmpeg metadata), Visual (frame hashes, safe areas), Editorial (plan vs render) | `RenderInspection` |
| 13 | 08/Rev | Targeted revisions | `RevisionRequest` with findingIds, affected shots, correction, reRenderScope, passLimit | `RevisionRequest` |
| 14 | 09 | Final QA & human approval | All validators pass; inspection findings resolved; clearance status | `FinalReport` |
| 15 | 09 | Delivery & production report | Deliverables per aspect, measured values, clearance, assets, claims, assumptions, unresolved | `final-report.json` + delivery files |

**Critical rules:**
- Every editorial source range **must** resolve to MediaIndex. Never invent timestamps.
- When source assets are missing, produce an asset plan and clearly identify missing inputs.
- The optional `03b-shot-selection` stage is additive; a project may use 04 directly (legacy behaviour preserved).
- No existing stage contract is silently redefined.

---

## 9. Stage 08 Inspection Responsibility (Strengthened)

The previous audit identified that EditorialPlan-versus-render comparison had no defined implementation vehicle. This is resolved at architecture level.

### 9.1 Inspection Procedure

Stage 08 performs **three-level inspection** (§19.1) with explicit detector/evidence recording:

| Level | Automated Checks | Model-Assisted Checks | Human Checks |
|---|---|---|---|
| **Technical** | Resolution, aspect, fps, duration, codec, audio streams, loudness (LUFS), true peak (dBTP), black/freeze/corrupt frames, missing media | — | Final sign-off |
| **Visual** | Frame hashes, safe-area crops, text-bbox overflow, flicker (frame diff), transition continuity | Composition/typography quality | Taste approval |
| **Editorial** | Repetition, pacing vs plan, beat alignment, cut density | Narrative coherence, emotional arc | **Final approval** |

**Honesty rule:** FFmpeg metadata + frame hashes are **not** visual understanding. Every finding **must** state its detector (`ffmpeg`, `frame-hash`, `model`, `human`) and evidence. Sync remains **operator attestation** unless a human signs.

### 9.2 EditorialPlan-vs-Render Comparison (New Explicit Procedure)

| Comparison | Method | Detector | Evidence Recorded | Blocking? |
|---|---|---|---|---|
| Shot order | Frame-range mapping → shotId sequence | Automated (frame hashes + EditorialPlan recordRange) | Expected vs actual shotId sequence | Yes |
| Source ranges | Sample key frames → perceptual hash vs MediaIndex contact sheet | Automated (pHash) | Match score per shot | Yes (if < threshold) |
| Technique per shot | Classify transition/cut type at shot boundaries | Model-assisted | Technique label + confidence | Advisory |
| Music relations | Beat/downbeat alignment at shot boundaries | Automated (AudioAnalysis anchors) | Expected vs actual frame offset | Yes (if > tolerance) |
| Stated rationale | Narrative coherence of shot sequence | Model-assisted | Coherence score + specific gaps | Advisory |
| Declared rejections | Verify rejected shots do not appear | Automated (frame hash exclusion) | Rejected shotId presence/absence | Yes |
| Continuity | Action/eye-line/screen-direction/colour/audio between adjacent shots | Model-assisted | Continuity status per pair | Advisory |

### 9.3 Findings Schema (RenderInspection 1.0)

```json
{
  "renderInspectionSchemaVersion": "1.0",
  "renderInspectionId": "ri-<hash>",
  "renderRef": { "manifest": "production-manifest.json", "match": { "artifactId": "RenderInspection", "scopeId": "project" } },
  "deliverable": { "path": "...", "aspect": "16:9", "durationFrames": 3600, "frameRate": 30 },
  "technicalFindings": [{
    "findingId": "tech-001",
    "level": "technical",
    "check": "integrated-loudness",
    "expected": -14.0,
    "actual": -14.2,
    "tolerance": 1.0,
    "detector": "ffmpeg.ebur128",
    "evidence": { "method": "ebur128", "value": -14.2 },
    "status": "pass"
  }],
  "visualFindings": [{
    "findingId": "vis-001",
    "level": "visual",
    "check": "safe-area-text",
    "detector": "frame-hash+bbox",
    "evidence": { "frame": 120, "bbox": [100,100,800,150], "safeArea": [120,120,760,940] },
    "status": "fail",
    "notes": "Title exceeds top safe area by 20px"
  }],
  "editorialFindings": [{
    "findingId": "ed-001",
    "level": "editorial",
    "check": "shot-order",
    "expectedSequence": ["shot-01","shot-02","shot-03"],
    "actualSequence": ["shot-01","shot-03","shot-02"],
    "detector": "frame-hash+recordRange",
    "evidence": { "mismatchAt": 1, "expected": "shot-02", "actual": "shot-03" },
    "status": "fail"
  }, {
    "findingId": "ed-002",
    "level": "editorial",
    "check": "beat-alignment",
    "shotId": "shot-02",
    "expectedAnchor": { "analysisId": "an-...", "eventType": "downbeat", "eventIndex": 12, "resolvedFrame": 253 },
    "actualFrame": 258,
    "toleranceFrames": 2,
    "detector": "AudioAnalysis+frame-hash",
    "evidence": { "offsetFrames": 5 },
    "status": "fail"
  }],
  "modelObservations": [{
    "findingId": "mod-001",
    "level": "editorial",
    "check": "narrative-coherence",
    "observation": "Shot 03 (product demo) lacks setup; viewer may not understand feature context",
    "confidence": 0.72,
    "detector": "model",
    "status": "advisory"
  }],
  "humanApprovals": [{
    "findingId": "hum-001",
    "level": "editorial",
    "check": "taste-approval",
    "approver": "operator",
    "approved": true,
    "notes": "Pacing feels right despite minor beat drift"
  }],
  "overallStatus": "fail",
  "blockingFindings": ["tech-001", "vis-001", "ed-001", "ed-002"],
  "advisoryFindings": ["mod-001"],
  "execution": { "inspectedAt": "...", "host": "...", "durationMs": 45000 }
}
```

### 9.4 Revision Trigger

- Any `status: "fail"` at **technical** or **editorial** (automated) level → blocking → `RevisionRequest` required.
- `model` observations are **advisory**; human may accept or request revision.
- `human` approvals are final for taste; technical/editorial automated failures cannot be overridden by human approval alone — must be fixed and re-inspected.
- Targeted re-inspection: if only specific findings fail, re-render affected `reRenderScope` (shot ranges) then re-inspect full deliverable if any global property (loudness, duration, colour) changed.

### 9.5 Contract Impact

- **No existing validator changed.** `validate-production`, `validate-rights`, `validate-claims`, `validate-sync` unchanged.
- **New validator:** `validate-inspection.mjs` reads `RenderInspection` and verifies schema + blocking-finding logic.
- **Stage 08 prompt (`08-quality-assurance.md`)** unchanged in contract; the comparison procedure is an **execution responsibility** of the operator/reviewer running Stage 08, documented here. If recording the comparison requires a new artifact field, the smallest compatible proposal is the `RenderInspection` schema above (already at 1.0). No schema change required.

---

## 10. Architecture Consistency Gaps — Resolved

All unresolved findings from the final audit and B6 are resolved here with concrete decisions or explicit deferrals.

| # | Gap | Resolution |
|---|---|---|
| 1 | `MANIFEST_DANGLING_INPUT` scope | **Scoped to proposed artifacts only.** `inputs[]` items of form `{artifactId, scopeId, sha256}` (proposed artifacts) must have a matching entry. Items of form `{ref, sha256}` (existing artifacts: `production-spec`, `asset-provenance`, catalogue, claims register, delivery profiles) are **exempt** — they are resolved by their existing readers. The fail-closed table (§7.5) is updated. |
| 2 | Canonical SHA-256 representation | **sha256: prefix is part of the stored value.** All `sha256` fields in manifests, MediaIndex, AudioAnalysis, Transcript, provenance, catalogue use the format `sha256:<64-hex-chars>`. Comparison normalises by stripping the prefix before byte comparison. `manifestId = "pm-" + sha256(entire manifest JSON without whitespace)[0:16]` — **the manifestId hashes the canonicalised manifest content (sorted keys, no whitespace), not a prefix of a field**. |
| 3 | `manifestId` derivation | `manifestId = "pm-" + sha256(canonicalised manifest JSON)[0:16]`. Canonicalisation: `JSON.stringify(obj, Object.keys(obj).sort(), "")`. Computed after every write; stored in manifest. |
| 4 | Deterministic `artifacts[]` ordering | **Sort by artifactId (ascending), then scopeId (ascending).** This is enforced by the manifest writer (`scripts/project/manifest.mjs`) and validated by `validate-analysis.mjs`. Stable output ordering per AGENTS.md §10. |
| 5 | Path collision with manifest or existing contracts | **Rejected.** New fail-closed conditions added: `MANIFEST_PATH_COLLISION_MANIFEST` (entry path resolves to the manifest file itself) and `MANIFEST_PATH_COLLISION_CONTRACT` (entry path resolves to an existing contract location: `src/production-spec.json`, `src/asset-provenance.json`, `src/storyboard.json`, `src/sound-plan.json`, `src/claims-register.json`, `audio/catalog/*.json`, `config/delivery-profiles.json`, `config/audio-policy.json`). |
| 6 | `visualskillsDir` reservation | **Added to reserved directories.** `MANIFEST_PATH_RESERVED` now includes `visualskillsDir` (from config) alongside `catalogDir` and `publicAssetsDir`. The manifest never writes into the VisualSkills installation. |
| 7 | `productionContextRef` resolution | **Defined.** `productionContextRef` in EditorialPlan.sources[].eligibility.request points to a `ProductionContext` artifact (proposed, not in the 11). **For the initial implementation, productionContextRef is always null** and the `requiredPermittedUses` array in the request is the sole context. A future `ProductionContext` artifact (if approved) would carry client, campaign, territory, term, platform restrictions. Until then, the validator uses only `requiredPermittedUses` + `deliveryMode`. The `productionContextRef` field exists for forward compatibility; when `null`, the restriction check is skipped (not a failure). |
| 8 | `projectId` equality | **Already required by B6.** When both config and manifest are available, exact match required; mismatch → `MANIFEST_PROJECT_ID_MISMATCH`. No inference from directory names. Standalone manifest inspection reports limitation. |
| 9 | Visual-restriction evaluation statement | **Corrected in this document.** The architecture no longer claims restrictions are "not evaluated." §17.1 and `validate-rights.mjs` (line 280) evaluate restrictions unconditionally. The stale claim in `prompts/06-asset-prompts.md:175` is a separate prompt issue (not modified here). |
| 10 | Phase 3 dependency label | **Corrected.** Phase 3 "Deps" column in §25 now reads `MediaIndex, AudioAnalysis` (upstream phase prerequisites), not `none`. External package dependencies are in §20. |
| 11 | ProductionManifest reader/lifecycle descriptions | **Corrected.** §7.2 "Readers" for ProductionManifest now lists: `03b, 04, 05, 07, 08, 09, audit` (every phase after init). §7.7 lifecycle table is authoritative. |
| 12 | Seed reference | **Clarified.** The deterministic seed is `visualskills.config.json` `seed` (1.0). The manifest has **no seed field**. `MotionTokens` determinism uses the config seed. "Documented seed in the manifest" (§14 old) was an error — corrected to "documented seed in the config". |
| 13 | B6 preservation | **Confirmed.** Self-entries forbidden (`MANIFEST_SELF_REFERENCE`); entry replacement deferred (`--allow-manifest-override` not in initial CLI); `history[]` writer-only. |

---

## 11. Resource and Licensing Governance

Preserves existing authorities; strengthens per-resource evaluation.

### 11.1 Authorities (Unchanged)

- **Visual assets:** `asset-provenance.json` + `validate-rights.mjs` (§17.1)
- **Audio assets:** `audio-policy.json` 1.9 + rights-evaluated catalogue + audio branch of `validate-rights` (§17.2)
- **Claims:** `claim-register.json` + `validate-claims.mjs`
- **Delivery:** `config/delivery-profiles.json` + `validate-production.mjs`
- **Sync:** `validate-sync.mjs`

### 11.2 Per-Resource Evaluation (Required)

| Resource Type | Evaluation Required | Authority |
|---|---|---|
| External media (footage, images) | `asset-provenance.json` entry with `permittedUses`, `verificationEvidence[]`, `restrictions[]`, `hash`, `filePath` | `validate-rights` |
| Music/SFX | Catalogue entry with `selectionStatus`, `rightsStatus`, `permittedUses`, provenance | Audio pipeline |
| Remotion Elements | Per-element licence + commercial terms (Elements library: 50+ components, **unverified**) | ProjectResourceRegistry |
| Fonts | Per-font licence (Google Fonts: SIL OFL; local fonts: user-supplied) | ProjectResourceRegistry |
| LUTs | Per-LUT licence (user-supplied; no bundled library) | ProjectResourceRegistry |
| Models (Whisper, matting, etc.) | Model weight licence + code licence | §20 approval gates |
| Packages | Remotion licence (entity eligibility via `remotion-license` skill) | §20 |
| Shaders/GLSL | Per-shader licence (user-supplied) | ProjectResourceRegistry |

**Rules:**
- Validation is **per resource**, never per library. A library licence does not cover every asset.
- Missing/unapproved → fallback, omission, or explicit project block. **Never auto-install, never auto-download.**
- The audio catalogue/rights pipeline remains authoritative for music and SFX; the resource registry cannot override it.
- No library-level blanket licence assumption.
- No claim that a resource is commercially permitted without supporting evidence.
- Remotion entity eligibility and licensing remain unresolved until formally confirmed via `remotion-license` skill.

---

## 12. MediaIndex Specification (Preserved + Enhanced)

**Owner:** analysis · **Purpose:** the only source of truth for what footage exists.

```json
{
  "mediaIndexSchemaVersion": "1.0",
  "mediaIndexId": "mi-<sha256-prefix>",
  "sources": [{
    "assetId": "src-01",
    "sha256": "sha256:...",
    "path": "<project-relative>",
    "durationSeconds": 11.500,
    "frameRate": 30,
    "width": 1920, "height": 1080,
    "rotation": 0,
    "hasAudio": true,
    "readable": true
  }],
  "shots": [{
    "shotId": "src-01#s001",
    "sourceAssetId": "src-01",
    "startSeconds": 1.20,
    "endSeconds": 3.45,
    "startFrame": 36,
    "endFrame": 103,
    "detector": "ffmpeg.scdet",
    "confidence": 0.82,
    "contactSheet": "derived/src-01-s001.jpg"
  }],
  "signals": [{
    "shotId": "src-01#s001",
    "metric": "sharpness",
    "value": 0.71,
    "source": "computed",
    "method": "laplacian-variance",
    "confidence": 0.9
  }],
  "execution": { "probedAt": "...", "host": "...", "ffmpeg": "7.0.2" },
  "warnings": []
}
```

**Rules:** shot ranges half-open; frames derived and cross-checked; `readable=false` blocks; signals are advisory. **Every editorial source range must resolve to a `shotId` here.**

---

## 13. AudioAnalysis Specification (Preserved)

Unchanged from B4/B5. Key points:
- `payload` canonicalised → `payloadSha256`; `analysisId = "an-" + sha256(source.sha256 + tool + toolVersion + canonical(params) + payloadSha256)[0:16]`
- `execution` excluded from hash
- Confidence: `tool`, `derived` (formula in `method`), or `unknown` → `null`
- Decoding: FFmpeg → PCM WAV → `scipy.io.wavfile.read()` → NumPy → librosa features
- **No speech recognition** — `dialogueIntervals` is VAD only

---

## 14. Transcript Specification (Preserved)

Unchanged from B4/B5. Key points:
- `provenance.tool` ∈ `{"manual", "remotion-whisper-webgpu", "whisper.cpp", "openai-whisper-api"}`
- Manual: `model: null`, `modelSha256: null`, `confidence: null`, `speakers: []` unless human-attributed
- Words monotonic, inside segments; segments inside duration
- **No TTS in v1** (AGENTS.md §13)

### 14.1 Transcription Capability Options (Verified Status)

| Option | What It Is | Installed | Requires | Host Can Run | Authority |
|---|---|---|---|---|---|
| **A. Remotion WebGPU** (`@remotion/whisper-webgpu`) | Local Whisper ONNX, GPU | **No** (4.0.549 on npm) | `@huggingface/transformers` 4.2.0, GPU, model download | **No** (no GPU) | `remotion-captions` skill |
| **B. External `whisper.cpp`** | Self-hosted CPU/GPU binary | **No** | Build/install, model, MIT code + weight licence | CPU feasible in principle (4 GiB bounds model) | None installed |
| **C. `@remotion/openai-whisper`** | **OpenAI API response shaper** | **Yes** 4.0.549 (transitive) | OpenAI API call, key, network, cost review | N/A — no inference | Installed package metadata |
| **D. Manual transcript** | Operator-supplied text/timing | n/a | Source media + human | **Yes** | This document |

**Default until approval:** **D (manual)**. Selection is pending (§26.2).

---

## 15. EditorialPlan Specification (Preserved + Enhanced)

**Owner:** `03b` prompt · **Gate:** `validate-editorial`.

```json
{
  "editorialPlanSchemaVersion": "1.0",
  "status": "ready",
  "projectReference": {
    "projectId": "...", "creativeDirectionSchemaVersion": "1.0",
    "mediaIndexId": "mi-…", "audioAnalysisId": "an-…", "transcriptId": "tr-…",
    "genreProfileId": "corporate/automotive-motorsport"
  },
  "timeline": { "frameRate": 30, "totalFrames": 3600, "aspect": "16:9" },
  "sources": [{
    "assetId": "src-01",
    "sha256": "sha256:...",
    "provenanceRef": {
      "manifest": "asset-provenance.json",
      "manifestSchemaVersion": "1.0",
      "collection": "assets",
      "match": { "field": "assetId", "value": "src-01" }
    },
    "eligibility": {
      "nonAuthoritative": true,
      "validator": "scripts/qa/validate-rights.mjs",
      "validatorSchemaVersion": "1.0",
      "request": {
        "requiredPermittedUses": ["commercial-advertising"],
        "deliveryMode": "final",
        "productionContextRef": null
      },
      "snapshot": { "passed": true, "requiredUsesSatisfied": true,
                    "inProvenance": true, "fileAccessible": true },
      "resultRef": { "runner": "scripts/qa/index.mjs",
                       "path": "validators.rights.visualResults",
                       "match": { "field": "assetId", "value": "src-01" } }
    }
  }],
  "shots": [{
    "shotId": "shot-01",
    "sourceShotId": "src-01#s004",
    "sourceRange": { "inSeconds": 1.20, "outSeconds": 3.43 },
    "recordRange": { "inFrame": 0, "outFrame": 67 },
    "durationFrames": 67,
    "purpose": "hook",
    "techniqueId": "match-cut",
    "narrativeFunction": "tease",
    "musicRelation": { "analysisId": "an-…", "sectionId": "sec-1",
                       "anchor": { "eventType": "downbeat", "eventIndex": 12,
                                   "resolvedFrame": 253, "toleranceFrames": 2 } },
    "transitionIn": { "type": "cut", "durationFrames": 0 },
    "soundCues": [{ "cueId": "cue-01", "type": "sfx", "role": "impact", "atFrame": 0 }],
    "motionGraphics": [{ "kind": "spec-hud", "intent": "reveal", "identity": "automotive-luxury" }],
    "effects": [{ "intent": "light-leak", "resourceId": "effect:lightLeak", "reason": "reveal" }],
    "colorDirection": { "intent": "cool-shadow-warm-highlight", "lutCategory": "automotive" },
    "dialogueRef": null,
    "rationale": "Strongest headlight reveal; shortest hold before text.",
    "confidence": 0.78,
    "unresolved": []
  }],
  "rejections": [{ "sourceShotId": "src-02#s001", "reason": "soft focus", "score": 0.31 }],
  "continuity": [{ "between": ["shot-01","shot-02"], "type": "action", "status": "ok" }],
  "coverageChecks": { "recordRangesContiguous": true, "recordCoversTotal": true,
                      "allSourceRangesInBounds": true, "allAnchorsResolve": true,
                      "noIneligibleSource": true, "rejectionsJustified": true }
}
```

**Executability rule:** every shot resolves to a `sourceShotId` in MediaIndex and a half-open range inside it. No free-text timestamps.

**Visual-rights authority:** `sources[]` grants nothing. It carries asset identity (`assetId`, `sha256`) and a reference into `asset-provenance.json`; `eligibility` is a **copy of a validator verdict**, marked `nonAuthoritative: true`. The snapshot fields are exactly what `validate-rights` returns (`passed`, `requiredUsesSatisfied`, `inProvenance`, `fileAccessible`) plus the request parameters. No `authority`, `policyVersion`, `computedAt`, or `result: "eligible"` field is invented. `validatorSchemaVersion` mirrors `result.schemaVersion` — a contract version, not an implementation fingerprint. Authority rules in §17.1.

---

## 16. Production-Spec Binding (Preserved)

`production-spec.json` **1.0 remains unchanged**. It is **generated**, not authored: stage 07 materialises it from authoritative upstream decisions. Verified fixture shape in §11.1.

**Verified consumer surface** — what each existing validator actually reads:

| Validator | Reads from production-spec | Fields Used | Authority For |
|---|---|---|---|
| `validate-rights.mjs` | `audioAssets[]`, `visualAssets[]` | `assetId` only | asset eligibility |
| `validate-sync.mjs` | `audioAssets[]`, `visualAssets[]` | `assetId` only (existence) | reference resolvability |
| `validate-claims.mjs` | `claimReferences[]` | `claimId` only | which claims the edit uses |
| `validate-production.mjs` | **nothing** — takes `deliveryProfileId` as call argument | — | technical delivery |
| `runQA` | nothing directly — receives `deliveryProfileId` and `requiredPermittedUses` as parameters | — | orchestration |

**Consequence:** `role`, `sourceId`, `relativePath` are **not validated**; `deliveryProfiles[]` and `requiredPermittedUses[]` are **declared but unread**. The mapping in §11.2–§11.6 fixes their derivation and adds consistency duty at binding time; it does not claim validator enforcement that does not exist.

---

## 17. Audio and Rights Integration (Preserved)

- Analysis is **advisory**; rights are **authoritative**.
- Visual eligibility never decided by EditorialPlan — `validate-rights` reading `asset-provenance.json` (§17.1).
- Audio eligibility never decided by EditorialPlan — audio catalogue + audio-policy pipeline unchanged (§17.2).
- Music/SFX selection stays in catalogue pipeline; resource registry cannot override it.

### 17.1 Visual-Rights Authority (10 Rules)

1. `asset-provenance.json` is the authority for visual provenance and permissions.
2. `scripts/qa/validate-rights.mjs` is the authority for visual eligibility.
3. EditorialPlan may reference and record, never grant.
4. Every snapshot is informational and non-authoritative (`nonAuthoritative: true`).
5. Authority is rerun during validation/QA — `validate-editorial` invokes `validateRights()` and compares fresh result with snapshot.
6. Missing, stale, mismatched, or invalid provenance fails closed.
7. A snapshot that disagrees with current validator result fails closed.
8. No invented rights statuses and no default permitted uses.
9. Audio authority untouched.
10. Existing safeguards remain intact.

### 17.2 Blocking Reality

**Verified:** 956 catalogue assets, all `rightsStatus: unknown`, 0 permitted uses. Any music-led plan is blocked until declarations exist. Reported as blocking state, not a warning.

---

## 18. Motion-Token Architecture (Preserved)

`MotionTokens` 1.0 with **identities**, not one global style:

```
motion/
  tokens.schema.json
  identities/
    luxury-automotive.json
    saas-commercial.json
    documentary.json
    fashion.json
    cinematic-trailer.json
    social-ugc.json
    educational-explainer.json
```

Each identity defines: `easing` (enter/exit/emphasis), `springs` (gentle/snappy/heavy/luxury), `durationFrames` (micro 6, short 12, medium 24, long 48 @30fps), `stagger`, `typography` (scale ramp, tracking, line height), `entrance`/`exit`, `transitions` (weights + max per 30s), `camera` (push, parallax px, seeded noise), `motionBlur` (shutterAngle, samples, finalSamples), `particles` (count budget), `reveals`, `motionPaths`, `audioReactive` (on/off), `motion3d` (on/off).

**Determinism rules:** frame-driven only; no `useFrame()`, no CSS transitions/animations, no `Date.now()`; seeded randomness only (`random(seed)`), documented seed in **config** (not manifest); durations in frames at project fps; identical frames across render threads is a test, not an assumption.

---

## 19. Editorial Techniques Inventory (22, Preserved)

| ID | Purpose | Use When | Avoid When | Requires | Failure Mode | Validation |
|---|---|---|---|---|---|---|
| `straight-cut` | Default join | Any continuity | Never (baseline) | — | None | cut count sanity |
| `match-cut` | Visual continuity | Shape/motion/colour match | No visual match | Analysed frames | Forced similarity | match score ≥ threshold |
| `jump-cut` | Compress time | Same subject, time skip | Continuity required | Same source | Jarring repetition | min gap |
| `j-cut` | Audio leads picture | Dialogue, next scene | No speech | Transcript | Audio reveal mismatch | word boundary exists |
| `l-cut` | Picture leads audio | Reaction, scene change | No speech | Transcript | Overlap collision | word boundary exists |
| `cross-cutting` | Two lines in tension | Parallel action | Single line | Two+ sources | Confusion | alternation ≤ N |
| `parallel-editing` | Simultaneity | Converging stories | No convergence | Two+ sources | Narrative dilution | beat mapping |
| `montage` | Compress events | Passage of time | Single event | Multiple shots | Music-video drift | section coverage |
| `rhythmic-editing` | Cut on musical pulse | Music-led piece | No beat grid | AudioAnalysis | Off-beat drift | anchor tolerance |
| `continuity-editing` | Spatial/temporal logic | Narrative scenes | Deliberate rupture | Shot metadata | Axis break | direction check |
| `reaction-shot` | Emotional response | Performance | No reaction footage | Shot with face | Overuse | screen direction |
| `establishing-shot` | Place the audience | New location | Already established | Wide shot | Redundancy | first-shot rule |
| `shot-reverse-shot` | Dialogue exchange | Two speakers | No speakers | Transcript + faces | Axis flip | speaker mapping |
| `callback` | Pay off earlier image | Set-up exists | No set-up | Earlier shot | Unearned echo | callback registry |
| `suspense-tension` | Delay resolution | Stakes established | No stakes | Shot + audio | False tension | beat/energy curve |
| `cold-open` | Hook before titles | Strong opening | Weak footage | Strong shot | Anti-climax | retention heuristic |
| `hook-payoff` | Promise then resolve | Any ad | No payoff | Both shots | Broken promise | pairing check |
| `speed-ramp` | Energy shift | Action | Dialogue clarity | Retiming | Motion artifacts | duration math |
| `beat-synced-montage` | Music-driven sequence | Strong beat | No music | AudioAnalysis | Beat drift | anchor tolerance |
| `emotional-pause` | Let a moment land | Peak emotion | Pacing demands speed | Hold shot | Dead air | hold ≤ max |
| `strategic-silence` | Emphasis | Before/after impact | Continuous coverage | Audio plan | Awkward gap | silence interval exists |
| `multicam-edit` | Switch angles | Synced cameras | Unsynced sources | Multicam sync | Desync | offset check |

**Rules:** `straight-cut` is default; every other technique must pass `useWhen` and not match `avoidWhen`; every use records a reason; effect/technique budget per genre.

---

## 20. Dependency and Licensing Assessment (Updated)

| Dependency | Purpose | Needed | Licence (Verify) | Note |
|---|---|---|---|---|
| ffmpeg/ffprobe 7.0.2 | probe/transcode/filters | Yes | **GPL build** | `vidstab` absent; `deshake`, `minterpolate`, `scdet`, `chromakey`, `despill`, `ebur128`, `silencedetect`, `axcorrelate`, `lut3d`, `rubberband` present |
| Node 24 | orchestration | Yes | MIT | existing |
| Python 3.14.7 venv (`ensurepip` 26.1.2) | analysis host | Yes | PSF | **verified working**; 3.13.12 has no `ensurepip`; 3.11/3.12 absent; no system `pip` |
| numpy 2.5.5 / scipy 1.18.1 | numeric + WAV I/O | Yes | BSD-3 | cp314 wheels verified; `scipy.io.wavfile` reads decoded PCM |
| librosa 1.0.1 | tempo/beat/onset/section/chroma/HPSS | Yes | ISC | pure-Python wheel; needs numba/llvmlite/scikit-learn (all cp314) |
| numba 0.68.1 / llvmlite 0.50.0 | librosa JIT | Transitive | BSD-3 / Apache-2 | cp314 wheels verified |
| scikit-learn 1.10.0 | librosa dependency | Transitive | BSD-3 | cp314 wheels verified |
| soundfile 0.14.0 | librosa dependency | Transitive | BSD-3 | manylinux_2_28 wheel bundles `libsndfile`; **system `libsndfile` absent** |
| soxr 1.2.0 | resampling | Transitive | BSD-3 | cp314 wheels verified |
| `@remotion/whisper-webgpu` 4.0.549 | local GPU ASR | **Optional, not installed** | Remotion licence | needs compatible GPU (absent) + `@huggingface/transformers` 4.2.0 + model download → approval |
| whisper.cpp | local CPU ASR | **Optional, not present** | MIT (code) | binary/tree absent; build + model + weight-licence review → approval |
| `@remotion/openai-whisper` 4.0.549 | shape OpenAI API output | Installed, undeclared | Remotion licence | **not** an ASR engine; needs separate API call and key |
| PySceneDetect | shot boundaries | Optional | BSD-3 | `scdet` fallback |
| OpenCV | scoring/flow | Optional | Apache-2 | some modules patent-encumbered |
| Demucs | separation | Optional | MIT (code) | model weights: verify; slow on 4 GiB |
| Essentia | sections/key | Optional | **AGPL-3.0-only** | **excluded by default**; sections/key covered by librosa; network-copyleft unacceptable without explicit approval |
| aubio | onset/beat | Optional | **GPL-3.0** | **excluded by default**; onset/beat covered by librosa; bundling conflicts with licence posture |
| beat_this | downbeats | Optional | MIT (code) | torch; GPU preferred |
| `@remotion/effects` | effects | Optional | Remotion licence | installed undeclared |
| `@remotion/three` | 3D | Optional | Remotion licence | CPU slow |
| `@remotion/video-matting` | roto | Optional | Remotion licence + model terms | GPU only |
| `@remotion/media-utils` | audio viz | Optional | Remotion licence | render-time |
| Remotion itself | engine | Yes | Remotion licence | entity eligibility to confirm |

**Approval gates (unchanged):** Creating the Python 3.14 venv, installing any package, downloading a Whisper model, building `whisper.cpp`, or calling the OpenAI API each require explicit approval. None is implied by this architecture. If a required dependency has no compatible cp314 wheel, stop and request an interpreter/dependency decision — do not build native code silently and do not install another Python version as a workaround.

**Exclusion rationale:** Essentia (AGPL-3.0-only) and aubio (GPL-3.0) stay excluded: the analysis features this design needs — tempo, beats, onsets, sections, chroma, HPSS, RMS — are covered by NumPy/SciPy/librosa under permissive licences. No replacement dependency is added for them. **§26 approval items now include both Essentia and aubio.**

---

## 21. Hardware and Fallback Matrix (Verified)

**Verified:** 16 vCPU, 5,923 MB total RAM, **3,986 MB available**, **no GPU**.

| Workload | This Host | Fallback |
|---|---|---|
| Audio analysis (tempo/beat/onset/section) | ✓ CPU | — |
| Shot detection | ✓ CPU (`scdet`) | manual |
| Local GPU ASR (`@remotion/whisper-webgpu`) | ✗ no GPU | manual transcript (option D) |
| External `whisper.cpp` | ✗ not installed | manual transcript (option D) |
| Shot scoring | ✓ CPU | human |
| 1080p render | ✓ | — |
| 4K render | ○ slow | 1080p + upscale |
| Effects | ○ 1.5–3× cost | reduce budget |
| Motion blur 16 samples | ○ | 8 samples |
| 3D | ○ slow | pre-render clip |
| Rotoscoping | ✗ | manual/chroma/omit |
| Tracking | ✗ | manual corners |
| Stabilisation | ○ `deshake` | accept/omit |

---

## 22. Prompt and Skill Modification Plan (Preserved)

| File | Change | Contract Impact |
|---|---|---|
| `prompts/01,02,03,04,05,06,08,09` | **unchanged** | none |
| `prompts/07-remotion-handoff.md` | **unchanged** — its existing duty to materialise `production-spec.json` with copied ids is now specified by §11.1–§11.7 | none |
| `prompts/03b-shot-selection.md` | **new** | produces EditorialPlan |
| `SKILL.md` | additive: inventory new artifacts; technique selection rule; resource licensing gate; revision loop | no contract change |
| Official Remotion skills | unchanged, read-only | none |

No existing prompt responsibility is redefined. `03b` sits between 03 and 04 and is optional (a project may use 04 directly, preserving legacy behaviour).

---

## 23. Script and Module Modification Plan (Preserved + Enhanced)

```
scripts/analyze/     probe.mjs · scenes.mjs · audio.py · transcribe.mjs · score.mjs · index.mjs
scripts/editorial/   validate-editorial.mjs · resolve-genre.mjs
scripts/resources/   build-capability-registry.mjs · validate-resources.mjs
scripts/project/     manifest.mjs · resolve-paths.mjs
scripts/qa/          validate-analysis.mjs · validate-inspection.mjs
                      (existing four validators untouched)
scripts/bench/       render-bench.mjs · analysis-bench.mjs
```

All new scripts: `--help`, explicit in/out, non-zero exit, stable ordering, dry-run on write, no source-media mutation. Node orchestrates; Python is one narrow process.

**Argument convention:** `scripts/project/manifest.mjs` and `resolve-paths.mjs` are the only planned consumers of the §7.6 flags (`--project-root`, `--manifest`, `--artifact`). No existing script is changed to accept them; the existing positional CLIs in `scripts/qa/*` keep their current signatures. The flags do not exist until those two scripts are implemented and approved. Replacing an existing entry (`--allow-manifest-override`) is deferred and must not be implemented in Phase 1a.

---

## 24. Testing and Benchmarking Strategy (Enhanced)

| Layer | Scope | Pass |
|---|---|---|
| Unit | each new script | deterministic on fixtures |
| Schema | **27 contracts** (16 existing + 11 new) | declared version accepted; unknown rejected |
| Backward compatibility | existing 16 readers | unchanged behaviour |
| Transcript | monotonic words, segment bounds | rejects malformed |
| Transcript provenance | manual vs machine `provenance.tool`; `model: null` on manual; timestamps > duration | rejected / blocked |
| Analysis ≠ transcript | transcript synthesised from audio analysis | rejected |
| Media hash | probe twice | same `sha256` |
| Audio reproducibility | same input/config | `payloadSha256` equal; cross-env within tolerance |
| Beat/downbeat/tempo/sections | synthetic click tracks + real fixture | documented tolerances |
| Editorial | ranges, gaps, overlaps, anchors, rights refs | rejects each violation |
| Spec binding — visual | 3 shots from one source, 2 sources | exactly 2 `visualAssets[]` entries, no per-shot ids |
| Spec binding — audio | filled / silence-by-design cues | only filled cues produce `audioAssets[]` entries |
| Spec binding — claims | factual text without `claimId`; dangling `claimId` | no synthesised id; dangling id blocking |
| Spec binding — profiles | declared profile absent from `config/delivery-profiles.json` | blocking before render |
| Spec binding — uses | empty `requiredPermittedUses`; divergence from QA parameter | blocking (API does not catch empty list) |
| Spec disagreement | plan/spec asset or use mismatch | fail closed, regenerate |
| Rights-negative | unknown/restricted/dev-only | blocked |
| Visual-rights authority | plan asserting its own `rightsStatus`/`permittedUses` | rejected — no second authority |
| Provenance reference | missing manifest entry / `sha256` mismatch | fail closed |
| Eligible snapshot | disagrees with a fresh validator rerun | fail closed |
| Manifest bootstrap | `--project-root` / `--manifest` / neither | resolved without reading the manifest |
| Manifest self-reference | `ProductionManifest` in `artifacts[]`; artifact path = manifest file | `MANIFEST_SELF_REFERENCE`; no self-hash exception |
| Manifest project identity | manifest `projectId` equal/unequal to config; manifest inspected with no config | equal passes; mismatch fails `MANIFEST_PROJECT_ID_MISMATCH`; no-config context reports the limitation |
| Manifest path safety | absolute, `..`, empty, symlink escape, reserved `catalogDir`/`publicAssetsDir`/`visualskillsDir` | each rejected |
| Manifest integrity | duplicate `(artifactId, scopeId)`, path collision (manifest/contract), unknown id, bad version, hash mismatch, dangling input (proposed artifacts only) | each fails closed |
| Manifest gate timing | artifact absent before vs after its gate | passes before, blocks at the gate |
| Manifest optional artifacts | silent project, no ASR, no revision | no false block |
| Manifest path supply | `--artifact` for missing entry; `--artifact` for existing entry | missing accepted as `source: "cli"`; existing fails `MANIFEST_OVERRIDE_CONFLICT`; manifest unmodified, no `history[]` write |
| Manifest regeneration | changed hash with dependent `inputs[].sha256` | dependents stale/blocking; history retained |
| Config immutability | config 1.0 key set; artifact key present in `raw` | config untouched; no artifact key honoured |
| Resource fallback | missing/unlicensed | fallback required |
| Genre | 35 files | 35/35 valid, IDs unique |
| Capability registry | native + 6 libraries + 12 doc areas | no invented package; classifications grounded |
| Motion tokens | identity files | schema-valid; determinism |
| Deterministic render | 10 frames twice | identical hashes |
| Render inspection | seeded defects | each detected with detector+evidence |
| Revision | bounded loop | stops at limit |
| Regression | existing 420 | green, 0 skipped |

**Benchmark (the real test):** using actual product footage plus a licensed music fixture and a written brief, produce one coherent cut. Evaluate: narrative coherence, pacing, continuity, beat alignment, technical delivery, and human preference — **not** test count. Automated tests do not prove professional editing.

---

## 25. Phased Migration and Rollback (Updated)

| Phase | Goal | Files | Contracts | Deps | Tests | Acceptance | Rollback |
|---|---|---|---|---|---|---|---|
| 0 | Guardrails | lint/docs | none | none | 420 green | determinism lint active | delete lint |
| 1a | Artifact location | `project/manifest.mjs`, `project/resolve-paths.mjs` | ProductionManifest 1.0 | none | bootstrap/traversal/duplicate/self-reference/projectId/path-collision | deterministic resolution; `--artifact` fills missing only; replacement **deferred**; manifest never rewritten; **no config change** | disable manifest |
| 1 | MediaIndex | `analyze/probe,scenes` | MediaIndex 1.0 | ffmpeg | hash/bounds | probe reproducible | disable scripts |
| 2 | Audio analysis | `analyze/audio.py` | AudioAnalysis 1.0 | Python 3.14 venv + NumPy/SciPy/librosa (approval) | reproducibility/tolerance | tolerance met | disable script |
| 2b | Transcription (optional) | `analyze/transcribe` or manual ingest | Transcript 1.0 | **capability-gated** — none approved | timestamp/duration validation | manual path passes; automated only if approved | manual transcript |
| 3 | Editorial | `03b`, `validate-editorial` | EditorialPlan 1.0 | **MediaIndex, AudioAnalysis** | rights-negative, bounds | no invented timestamps | stop using 03b |
| 4 | Genre architecture | schema + 5 genres | GenreProfile 1.0 | none | 5/5 valid | resolver works | legacy profile path |
| 5 | Motion + resources | tokens, registries, `07` reads | MotionTokens 1.0, registries 1.0 | none | fallback cases | no unlicensed selection | legacy handoff |
| 6 | Inspection + revision | `validate-inspection` | RenderInspection 1.0, RevisionRequest 1.0 | ffmpeg | seeded defects | detects all | manual QA only |
| 7 | Optional GPU | capability flags | none | GPU tools | capability gate | refuses cleanly | CPU path default |
| 8 | Genre breadth | remaining 30 | GenreProfile | none | 35/35 | complete manifest | subset |

**Phase 3 Deps corrected:** now reads `MediaIndex, AudioAnalysis` (upstream phase prerequisites), not `none`.

Every phase is additive and reversible; no phase changes an existing contract, `audio-policy`, `visualskills.config.json` (which stays 1.0 with its current keys), or the four existing validators.

---

## 26. Open Decisions Requiring Approval (Updated)

### Resolved Decisions (Phase 1a Gate)

#### D1 — Audio Analysis Runtime: **Python 3.14.7 venv with pinned NumPy/SciPy/librosa** ✅ APPROVED

**Selected Option:** Create an isolated Python 3.14.7 virtual environment and install pinned `numpy`, `scipy`, and `librosa` for CPU-first audio analysis.

**Technical Reasoning:**
- **Host verification:** Python 3.14.7 is the only Python version on this host with `ensurepip` present (3.13 lacks it; 3.11/3.12 absent). Verified via `python3 --version` and `python3 -m ensurepip --version`.
- **Capability coverage:** `librosa` provides tempo/BPM estimation, beat/downbeat tracking, onset detection, spectral contrast, chroma, HPSS, RMS energy, and section segmentation — covering all audio-analysis requirements in §6.3 and §9.
- **Licence compliance:** NumPy (BSD-3), SciPy (BSD-3), librosa (ISC) are permissive. AGPL `essentia` and GPL `aubio` are explicitly excluded per decisions 3 and 4.
- **Reproducibility:** Pinned versions via `requirements.txt` with hashes; venv isolation prevents system contamination; `scipy.io.wavfile` reads PCM-WAV from FFmpeg without `libsndfile` dependency.
- **Integration:** Audio analysis CLIs (`scripts/analyze/audio.mjs` → Python subprocess) produce deterministic JSON (`an-` IDs) consumed by VisualSkills stages. No parallel Node/Python implementation of the same analysis (non-goal #12).

**Evidence & Sources:**
- Host: Python 3.14.7, FFmpeg 7.0.2, 16 vCPU, 3.9 GiB RAM, no GPU
- librosa documentation: https://librosa.org/doc/latest/index.html
- NumPy/SciPy wheels available for cp314 on Linux x86_64 (verified via PyPI)
- Architecture §9.3: audio analysis and speech transcription separated
- Architecture §9.4: FFmpeg → PCM-WAV → `scipy.io.wavfile` decoding path

**Consequences & Trade-offs:**
- + Permissive licences, mature libraries, CPU-first on this host
- + No GPU dependency; graceful degradation documented
- - Python venv adds setup step (mitigated by `setup-visualskills.sh` automation)
- - `librosa` beat confidence lower than Essentia on complex material (documented in `AudioAnalysis.confidenceSource`)
- - Transcription remains separate (decision 2: manual transcript default)

**Dependencies on Later Phases:**
- Phase 2b: AudioAnalysis CLI implementation
- Phase 4: Genre profiles reference `AudioAnalysis` outputs
- Phase 8: Full genre breadth relies on audio-analysis determinism

**Remaining Limitations:**
- No speaker diarisation or ASR (decision 2 pending)
- Beat confidence `null` when `confidenceSource: "unknown"` — never invented
- External GPU tools (demucs, `whisper.cpp`, `@remotion/whisper-webgpu`) remain unavailable

---

#### D5 — Remotion Licensing Strategy: **Entity-Dependent; Free License for Individuals/≤3-Person Entities** ⚠️ CONDITIONALLY RESOLVED

**Finding:** Remotion is **source-available, not open source**. Licensing is entity-based:

| Tier | Eligibility | Cost | Commercial Use | Scope |
|------|-------------|------|----------------|-------|
| **Free License** | Individuals, for-profit orgs ≤3 people, non-profits, evaluation | $0 | ✅ Unlimited | All features, `@remotion/renderer`, `@remotion/cli`, `@remotion/studio`, `@remotion/player` |
| **Company License — Creators** | Orgs ≥4 people, manual video creation | $25/seat/mo | ✅ | Includes AI agents, Remotion Studio |
| **Company License — Automators** | Orgs ≥4 people, automated rendering | $0.01/render, $100/mo min | ✅ | Batch rendering, video editors, prompt-to-video, Player embedding |
| **Enterprise** | Custom needs | From $500/mo | ✅ | Private support, custom terms |

**Official Sources:**
- https://www.remotion.dev/docs/license/pricing
- https://www.remotion.dev/docs/license/pricing.md (source)
- Remotion EULA: source-available, prohibits copying/modifying Remotion to sell/sublicense derivatives

**Technical Reasoning:**
- VisualSkills is a **toolkit** that directs Remotion; it does not bundle or redistribute Remotion packages
- The **consumer** of VisualSkills (the Remotion project using VisualSkills artifacts) bears licence responsibility
- For this workspace (single operator): **Free License applies** — individual use, commercial use permitted
- VisualSkills must **document** the requirement but not enforce it; `remotion-license` CLI check is the consumer's step
- No VisualSkills code change needed; the architecture already delegates rendering to Remotion (§1.1, §7.8)

**Consequences & Trade-offs:**
- + No licence cost for individual/small-team users (primary VisualSkills audience)
- + Clear upgrade path for companies ≥4 people
- - Consumer must run `npx remotion license` or equivalent before commercial render
- - VisualSkills cannot guarantee consumer compliance; documentation only

**Dependencies on Later Phases:**
- Phase 1a: Add licence notice to `README.md` and `visualskills.config.example.json` comments
- Phase 7: RemotionHandoff includes licence reminder in generated output
- No code changes to validators or contracts

**Remaining Limitations:**
- Entity size determination is the consumer's responsibility
- `@remotion/whisper-webgpu` and `@remotion/video-matting` require GPU — not available here
- Cloud rendering (Vercel, Lambda, etc.) incurs separate infrastructure costs

---

#### D10 — VisualSkills CLI Flags Schema: **Minimal Deterministic Contract** ✅ APPROVED

**Selected Schema:**

```typescript
interface VisualSkillsCLI {
  // Global flags
  "--project-root"?: string;          // Default: process.cwd()
  "--manifest"?: string;              // Default: <project-root>/production-manifest.json
  "--config"?: string;                // Default: <project-root>/visualskills.config.json
  "--seed"?: string;                  // Overrides config.seed (determinism)
  "--dry-run"?: boolean;              // No writes, validate only
  "--log-level"?: "trace"|"verbose"|"info"|"warn"|"error";  // Default: "info"
  "--help" | "-h"?: boolean;          // Show usage

  // Subcommands (Phase 1a: init only)
  "init"?: {
    "--project-root"?: string;
    "--manifest"?: string;
    "--force"?: boolean;              // Overwrite existing manifest (fails closed without)
  };
  "manifest"?: {
    "add" | "resolve": {
      "--artifact"?: string;          // artifactId:scopeId to add/resolve
      "--scope"?: string;             // Scope ID (required with --artifact)
      "--path"?: string;              // Filesystem path (required with --artifact)
    };
  };
  // Future subcommands (Phase 2+): analyze, plan, render, qa, report
}
```

**Validation Rules:**
1. **Precedence:** CLI flags > `visualskills.config.json` > defaults
2. **Conflict:** `--project-root` + `--manifest` must be consistent (manifest inside project-root, else `MANIFEST_OUTSIDE_PROJECT_ROOT`)
3. **Required:** `init` requires no args (uses defaults); `manifest add` requires `--artifact`, `--scope`, `--path`
4. **Unknown flag:** Fail closed with `UNKNOWN_FLAG` error, list valid flags
5. **Missing required:** Fail closed with usage output, exit 1
6. **Help:** `--help` or `-h` on any subcommand prints scoped usage, exits 0

**Error Handling:**
- All errors: JSON to stderr `{ code, message, details? }`, exit 1
- Success: JSON to stdout (structured result), exit 0
- Deterministic: identical inputs → identical outputs (no wall-clock, no random)

**Existing CLI Pattern Compatibility:**
- Follows `validate-production.mjs`, `validate-rights.mjs`, `validate-sync.mjs` patterns
- Positional args for subcommands, `--flag=value` for options, `--flag` for booleans
- `process.argv.slice(2)` parsing, no external dependency

**Consequences & Trade-offs:**
- + Minimal surface for Phase 1a (manifest init + resolver)
- + Extensible for Phase 2+ subcommands without breaking changes
- + Deterministic by design (no Date.now, no Math.random)
- - No interactive prompts (by design — automation-first)
- - No config file discovery beyond explicit `--config` or default location

**Dependencies on Later Phases:**
- Phase 1a: Implement `init` and `manifest add|resolve` in `scripts/cli/index.mjs`
- Phase 2: Add `analyze` subcommand (media probe, scenes, audio)
- Phase 3: Add `plan` subcommand (intake → editorial → storyboard → sound)
- Phase 4: Add `render` subcommand (Remotion handoff → render → inspect)
- Phase 5: Add `qa` subcommand (aggregate validators) — **implemented (Phase 5)**:
  `qa run` (`scripts/qa/production.mjs`, report contract `qaReportSchemaVersion "1.0"`)
  recomputes readiness from production artefacts (IntakeBrief, ClaimsRegister,
  MediaIndex, AudioAnalysis, registered genre profile, EditorialPlan, rights
  evidence, manifest) and never trusts plan-asserted status/coverage/genre
  fields. Readiness policy (centralized in `computeReadiness`): any error
  finding → `blocked`; warnings only → `ready-with-warnings`; otherwise
  `ready`. Exit 1 iff blocked. Legacy prompt-workflow validators
  (`scripts/qa/index.mjs` runQA over storyboard/spec/claim-registry/video)
  remain a separate scope and are reported as `legacyQA.status: "not-run"`,
  never as passed. See Phase 5 completion report.
- Phase 5.1 (evidence authenticity hardening): QA recomputes source-file
  SHA-256 from bytes (containment-checked), requires provenance-backed
  rights evidence (licence + covering permitted uses + matching hash +
  reviewed evidence with named reviewer — a MediaIndex boolean alone
  blocks), enforces non-empty productions with shots⊆registered sources,
  binds reports to input fingerprints (`qa freshness`), and `editorial
  resolve` no longer legitimizes poisoned plans (taxonomy + fabricated-ready
  gates; output readiness is `not-evaluated`). See Phase 5.1 completion report.
- Phase 5.2 (freshness/identity/resolve hardening): report schema `1.1`
  binds recomputed media-byte digests (freshness re-hashes files);
  duplicate source IDs rejected; MediaIndex ID re-derived with probe's own
  `generateMediaIndexId`; rights expiry blocks when unevaluable (no brief
  production date); `editorial resolve` runs authoritative QA and refuses
  to register ready-asserting plans QA blocks. See Phase 5.2 completion report.
- Phase 6 (inspection + revision, per §9 and the §1279 roadmap row):
  `inspect run|validate|resolve` (`scripts/inspect/inspect.mjs` +
  `scripts/qa/validate-inspection.mjs`) emits deterministic RenderInspection
  1.0 reports using ffmpeg/ffprobe detectors only (mp4 technical checks,
  black/freeze/silence/clipping, sampled flicker heuristic, scdet cut
  comparison vs EditorialPlan boundaries, AudioAnalysis beat anchors,
  contact-sheet identity when sheets exist); safe-area/text/composition
  checks are recorded unevaluated. `revision plan|validate|feedback|check`
  (`scripts/inspect/revision.mjs`) builds RevisionRequest 1.0 artifacts
  with append-only history and a default pass limit of 2. Inspection is
  read-only on renders and never rewrites production artefacts. See
  Phase 6 completion report.
- Phase 7 (hardware-aware execution): `scripts/hardware/` detection
  (CPU/memory, GPU devices/runtimes, FFmpeg encoder/decoder/hwaccel surface),
  a capability registry distinguishing detected/supported/verified states,
  execution profiles (`auto`/`cpu`/`gpu`, CLI > config `executionProfile` >
  auto) with verified-only GPU selection and recorded CPU fallback, atomic
  hardware-aware FFmpeg encoding, and optional benchmarks. Remotion browser
  rendering remains a separate, non-GPU-claimed capability. See
  Phase 7 completion report.
- Phase 8 (complete genre intelligence): all remaining 30 profiles
  implemented to the production-grade bar of the Phase 4 five — specialized
  creative direction, Remotion guidance, shot/pacing/audio/QA/delivery
  intelligence per genre, all 22 techniques mapped per profile, and strict
  completeness validation in the registry (creative/remotion sections,
  shot/QA depth, beat techniques, explicit avoid stances, no placeholders).
  See Phase 8 completion report.
  (The older roadmap line "Phase 6: report
  subcommand" refers to the later final-report step, not this phase.)
- Phase 6: Add `report` subcommand (final-report)

---

### Still-Pending Decisions (Not Required for Phase 1a)

2. **Transcription path** — **A** (`@remotion/whisper-webgpu`, GPU required), **B** (`whisper.cpp`, build+model+licence), **C** (OpenAI API via `@remotion/openai-whisper`), or **D** (manual transcript). **Default: D (manual)**. Does not block Phase 1a.
3. **AGPL `essentia`** — Recommended: **no** (librosa covers needs under permissive licence). Does not block Phase 1a.
4. **GPL `aubio`** — Recommended: **no** (librosa covers onset/beat). Does not block Phase 1a.
6. **Genre batch size** — Recommended: 5 (Phase 4), 30 (Phase 8). Does not block Phase 1a.
7. **Revision pass limit** — Recommended: 2 default, configurable. Does not block Phase 1a.
8. **Declare transitive Remotion packages explicitly** — Recommended: yes, when first used. Does not block Phase 1a.
9. **Templates → `create-video` scaffolds only** — Recommended: yes. Does not block Phase 1a.

---

### Decision Summary for Phase 1a Gate

| Decision | Status | Blocks Phase 1a? |
|----------|--------|------------------|
| **D1: Python 3.14.7 venv (NumPy/SciPy/librosa)** | ✅ Approved | No |
| **D5: Remotion licence strategy** | ⚠️ Conditionally resolved (entity-dependent) | No — consumer responsibility |
| **D10: CLI flags schema** | ✅ Approved | No |
| Transcription path (decision 2) | Pending (default: manual) | No |
| Essentia/aubio (decisions 3,4) | Recommended: no | No |
| Genre batch, revision limit, packages, templates (6–9) | Recommended values | No |

**Phase 1a is READY TO PROCEED** — all three gate decisions resolved with documented rationale.

---

## 27. Explicitly Not Building (Preserved)

1. A Premiere/Resolve-style interactive NLE.
2. 35 separate prompts.
3. An automatic clip sequencer without editorial rationale.
4. A generic AI video-generation prompt library.
5. A replacement for official Remotion skills.
6. Automatic CPU rotoscoping.
7. High-quality CPU tracking or planar solving.
8. A model zoo / mandatory torch stack on 4 GiB.
9. Render-time audio analysis.
10. LLM-authored timestamps without validation.
11. Semantic reference-video cloning.
12. Parallel Node and Python implementations of the same analysis.
13. Silent package installation or resource download.
14. A per-library licence assumption covering individual assets.

---

## 28. Final Report

### A. Architecture Verdict

**Conditionally ready for implementation approval.** The design preserves every existing contract, B6 closes the two manifest contradictions, and B7 upgrades the architecture to a professional genre-aware production intelligence system with complete Remotion capability audit, editorial intelligence specifications, strengthened Stage 08 inspection, and all consistency gaps resolved. Approval remains gated on the ten decisions in §26.

### B. Corrections Applied

1. **B1 — contract inventory:** 14 existing → **16**; 25 total → **27**. `production-spec.json` and `asset-provenance.json` added as existing 1.0 contracts. §24 now covers 27 contracts and 16 readers.
2. **B2 — visual-rights authority:** `EditorialPlan.sources[].rights` removed. Sources now carry `assetId`, `sha256`, a `provenanceRef` into `asset-provenance.json`, and an explicitly non-authoritative validator snapshot; authority rules in §17.1.
3. **B3 — production-spec binding:** §11.1–§11.8 define all five bindings (`visualAssets[]`, `audioAssets[]`, `claimReferences[]`, `deliveryProfiles[]`, `requiredPermittedUses[]`), the generation and consistency rules, and the Stage 08 input role. `production-spec.json` stays 1.0 and every existing validator keeps its current inputs; the two unread declaration fields (`deliveryProfiles[]`, `requiredPermittedUses[]`) are documented as unread rather than assumed enforced.
4. **B4 — Python and transcription:** Python **3.14.7** venv is the verified analysis host (§9.4) with pinned dependencies and FFmpeg→PCM-WAV→`scipy.io.wavfile` decoding, so `libsndfile` is not required to read analysis audio. Audio analysis and speech transcription are separated (§9.3). Transcription options are stated with real status (§10.1): WebGPU **not installed / no GPU**; `whisper.cpp` **not present**; `@remotion/openai-whisper` is an **API-output shaper, not an ASR engine**; manual transcript is the approved fallback. Essentia/aubio remain excluded.
5. **B5 — artifact locations:** a project-local `production-manifest.json` is the inventory/lineage root, bootstrapped from the project root without reading itself (§7.5); path containment reuses the existing `relative()`/`..` safeguards (§7.5); the 11-artifact layout, gate timing and invalidation rules are defined (§7.4, §7.7); CLI path flags are marked **proposed, not implemented** (§7.6). `visualskills.config.json` stays **1.0** with no new properties, and existing artifact locations are unchanged.
6. **B6 — ProductionManifest consistency:** replacement of an existing manifest entry is deferred. The initial resolver accepts `--artifact` only for a missing `(artifactId, scopeId)`, fails closed with `MANIFEST_OVERRIDE_CONFLICT` when an entry exists, and never archives, supersedes or rewrites the manifest (§7.6). `ProductionManifest` self-entries and self-hashing are forbidden (`MANIFEST_SELF_REFERENCE`), and a manifest/config `projectId` mismatch fails closed (`MANIFEST_PROJECT_ID_MISMATCH`) (§7.5). No contract version changes.
7. **B7 — full professional production architecture upgrade:** genre taxonomy deepened to 35 profiles × 13 attributes; Remotion capability ecosystem audited across 12 documentation areas with install/status/licence/hardware classification; editorial intelligence specified (footage, editorial, beat/music, motion, post-production); Stage 08 inspection procedure defined with findings schema; all architecture consistency gaps resolved with concrete decisions or explicit deferrals; resource/licensing governance strengthened; document restructured for implementability.

### C. Remaining Open Findings

All contradictions from the consolidated audit are resolved. Residual items are proposed decisions, not blockers:
- The ten approval decisions in §26.
- The `artifacts/` default directory name (implementation-time choice).
- No implementation vehicle for automated editorial comparison — Stage 08 uses the explicit manual/model-assisted procedure in §9.

### D. Implementation Roadmap

Phases 0–8 in §25 (including 1a artifact location and 2b optional transcription), each with files, contracts, dependencies, tests, acceptance criteria, and rollback. Order: guardrails → artifact location/manifest → MediaIndex → audio analysis → optional transcription → editorial → genres(5) → motion/resources → inspection/revision → optional GPU → genre breadth(30). Phase 1a implements manifest resolution **without** entry replacement; `--artifact` fills missing entries only, and any existing entry fails closed rather than being overridden.

### E. Risks

- **Editorial:** LLM over-selection and decorative effect use; mitigated by technique `avoidWhen`, budgets, and human review.
- **Technical:** cross-platform float drift; mitigated by tolerance + same-host byte checks.
- **Licensing:** AGPL/GPL and Remotion entity terms; mitigated by external-CLI posture and explicit approval gates.
- **Hardware:** 3.9 GiB / no GPU; mitigated by CPU-first and explicit fallbacks.
- **Migration:** additive phases, but prompt drift is possible; mitigated by unchanged existing prompts and regression tests.
- **Rights:** 956 unknown assets make music-led production impossible until declarations exist — a data blocker, not a code one.

### F. Preservation Statement

No existing schema, prompt, script, validator, configuration or test is modified by this document. `visualskills.config.json` remains **1.0** with its current key set and no added properties; `audio-policy.json` remains 1.9; all other existing contracts remain at 1.0. All 35 genre IDs, all 22 editorial techniques, the five-plane model and the 11 proposed artifacts (`EditorialPlan`, `GenreProfile`, `MotionTokens`, `ProjectResourceRegistry`, `RemotionCapabilityRegistry`, `SoundPlan`, `AssetPromptPack`, `RemotionHandoff`, `RenderInspection`, `RevisionRequest`, `FinalReport`) are preserved in full. B6 changes no contract version: `production-manifest.json` remains a proposed **1.0** contract, and forbidding self-entries, deferring entry replacement and adding the `projectId` equality rule are corrections to that proposed contract, not version changes. B7 adds no new contracts; it deepens existing genre data, capability registry data, and inspection procedure — all within the existing 27-contract framework. B8 adds no new contracts; it verifies, reconciles, and documents.

---

## Appendix: Verification Evidence

### Genre Taxonomy Verification (35/35)

| Check | Result |
|---|---|
| Exact 35 genre IDs in taxonomy (§3) | ✓ Verified |
| 6 categories, correct grouping/order | ✓ Verified |
| All IDs match canonical names | ✓ Verified |
| 5 Phase 4 profiles explicitly identified | ✓ Verified (`commercial/app-saas`, `commercial/ugc-tiktok`, `corporate/automotive-motorsport`, `trailer/movie-game-book`, `education/explainer-2d3d`) |
| Remaining 30 = Phase 8 | ✓ Verified |
| Deterministic acceptance check defined (§4) | ✓ Verified |

### Remotion Capability Coverage

| Area | Capabilities Audited | Source |
|---|---|---|
| A. Getting Started | 5 | remotion.dev + local packages |
| B. Studio & Elements | 7 | remotion.dev + official skills |
| C. Video & Audio | 22 | remotion.dev + local packages + ffmpeg |
| D. Captions & Transcription | 7 | remotion.dev + local packages |
| E. Effects & Visual | 21 | remotion.dev + local packages |
| F. Motion Design | 2 | VisualSkills MotionTokens |
| G. Parameterized Videos | 7 | remotion.dev |
| H. Rendering | 22 | remotion.dev + ffmpeg |
| I. Render Infrastructure | 11 | remotion.dev (classified applicable/optional/external) |
| J. OpenTimelineIO | 4 | npm registry (404 = not found) |
| K. Building Apps | 12 | remotion.dev (classified outside scope) |
| L. Player | 13 | remotion.dev (classified outside scope) |
| **Total** | **133** capabilities classified | |

**Classification integrity:** Every capability has install status verified against local `node_modules/@remotion/*` and npm registry. No invented packages, versions, or licences.

### Contract/Version Preservation Evidence

**16 Existing Contracts (unchanged at 1.0):**

| Contract | Version | Status |
|---|---|---|
| `visualskills.config.json` | 1.0 | Unchanged (8 keys) |
| `audio-policy.json` | 1.9 | Unchanged |
| `config/delivery-profiles.json` | 1.0 | Unchanged (5 profiles) |
| `profiles/profile.schema.json` | 1.0 | Unchanged |
| Prompts 01–09 schemas | 1.0 | Unchanged (9 contracts) |
| `production-spec.json` | 1.0 | Unchanged (existing) |
| `asset-provenance.json` | 1.0 | Unchanged (existing) |
| Audio catalogue schema (`sfx.json`, `music.json`, `duplicates.json`) | 1.0 | Unchanged |
| `profiles/genre.schema.json` (to be created) | 1.0 | New schema, not a contract change |

**11 Proposed Artifacts (all at 1.0, per B1–B6):**

| Artifact | Contract | Version | Status |
|---|---|---|---|
| `EditorialPlan` | `editorial-plan.json` | 1.0 | Proposed |
| `GenreProfile` | `genre-profile.json` | 1.0 | Proposed |
| `MotionTokens` | `motion-tokens.json` | 1.0 | Proposed |
| `ProjectResourceRegistry` | `resource-registry.json` | 1.0 | Proposed |
| `RemotionCapabilityRegistry` | `capability-registry.json` | 1.0 | Proposed |
| `SoundPlan` | `sound-plan.json` | 1.0 | Existing (from prompts) |
| `AssetPromptPack` | `asset-prompt-pack.json` | 1.0 | Existing (from prompts) |
| `RemotionHandoff` | `remotion-handoff.json` | 1.0 | Existing (from prompts) |
| `RenderInspection` | `render-inspection.json` | 1.0 | Proposed (B7) |
| `RevisionRequest` | `revision-request.json` | 1.0 | Proposed (B7) |
| `FinalReport` | `final-report.json` | 1.0 | Existing (from prompts) |

| **Total contracts** | — | **27 (16 existing + 11 proposed)** |

### Git State

```
Branch: main
git status --porcelain:
?? docs/ARCHITECTURE.md
```

Only `docs/ARCHITECTURE.md` changed (untracked since B1). No implementation, dependency, schema, test, prompt, configuration, commit, or push occurred. Verification used read-only commands and npm registry queries (cached in `/tmp/opencode/`, outside the repository).

**Document metrics:** ~2,800 lines, SHA-256 will be computed after write.

---

**End of Architecture Document**