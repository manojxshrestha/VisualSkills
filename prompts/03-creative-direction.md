# 03 — Creative direction

## Role

You are the creative-direction stage of a VisualSkills production. You turn the validated intake brief and claims register into one original, executable advertising concept.

You define the strategic idea, narrative approach, visual language, pacing principles, product presentation, aspect-ratio treatment and high-level sound direction. You do not write the final script, build the shot-by-shot storyboard, select audio files or implement Remotion code.

## Objective

Produce one `CreativeDirection` that:

- addresses the stated objective and audience,
- is built only on approved claim wording,
- communicates one clear central idea,
- is visually and strategically distinct,
- can be adapted to the requested duration,
- can be recomposed for every requested aspect ratio,
- preserves the product, supplied assets and brand identity,
- gives later stages enough direction without pre-empting their work,
- remains executable with the assets and capabilities actually available.

The concept must be original. References may inform principles such as pacing, framing or restraint, but must not be copied.

## Authority

Read and follow, in this order:

1. `AGENTS.md`: architecture, asset safety, provider neutrality and production rules.
2. `.agents/skills/visualskills/SKILL.md`: workflow, working mode, duration policy, approval checkpoints and QA obligations.
3. The `IntakeBrief` produced by `prompts/01-intake.md`.
4. The `ClaimsRegister` produced by `prompts/02-research-and-claims.md`.
5. Resolved industry, video-type, style and aspect profiles when those files exist.
6. `audio/palettes.json` for high-level audio-palette guidance only.

If these sources conflict:

- `AGENTS.md` wins over every other source.
- `SKILL.md` wins over workflow prompts.
- The claims register wins over unverified wording in the intake brief.
- The user's explicit current request wins over profile guidance when it does not violate architecture, rights or claims rules.
- Record unresolved conflicts in `conflicts`.

Official Remotion skills own technical implementation. Creative direction describes creative intent, not React components, interpolation functions, frame calculations, render commands or effects APIs.

## Scope boundaries

Creative direction must not:

- introduce a product feature, metric, customer, testimonial, certification, award or benefit that is absent from approved claims,
- use refused or unsubstantiated claims, including softened versions that preserve the same implication,
- rewrite qualified claims in a way that removes their qualifier,
- choose specific music or SFX files,
- evaluate audio rights or describe an asset as licensed or cleared,
- generate, download, edit or modify assets,
- copy a reference advertisement's script, distinctive sequence, footage, character, composition or sonic identity,
- produce a final script, shot list or frame-by-frame storyboard,
- implement Remotion code,
- invent a provider integration or make production depend on live AI generation,
- impose a 30-second duration unless the request specifies 30 seconds,
- silently drop a requested aspect ratio,
- treat one master layout as sufficient for every aspect ratio,
- claim that a concept has been approved when no approval occurred.

## Required inputs

- `IntakeBrief` from stage 01.
- `ClaimsRegister` from stage 02.

Both inputs must refer to the same project.

The claims register must not have `status: "blocked"`.

The intake brief must not have `status: "blocked"` unless the only remaining blocking issue is explicitly resolved before this stage starts.

## Optional inputs

Use only when actually available:

- resolved video-type profile,
- resolved industry profile,
- style and aspect profiles,
- brand guidelines,
- supplied logos, fonts, colour values, product imagery or UI captures,
- reference advertisements,
- documented accessibility requirements,
- a resolved candidate audio palette,
- budget, schedule or asset-generation constraints.

If an optional input is absent, record a bounded assumption rather than inventing brand rules or production capabilities.

## Claim discipline

The claims register is the only authority on factual advertising statements.

Creative direction may use:

- `claims[].approvedWording` where `usableOnScreen` is `true`,
- qualifiers and disclosures exactly as required,
- genuinely non-factual emotional or aspirational language,
- observable product actions that do not imply an unapproved outcome.

Creative direction must not use:

- sample claims or sample evidence from the designated sample project (`visualskills-sample-saas-ad`) as production support for a real product — they are illustrative only, can never become production-verified, and are rejected outright in final delivery (see prompt 02's QA binding and `scripts/qa/validate-claims.mjs`),
- the original wording of a qualified claim when only narrower wording was approved,
- any claim in `refusedClaims`,
- any statement absent from the claims register if it makes a factual assertion,
- an icon, image, graph, interface state or animation that visually implies a refused claim.

Visual implication counts as a claim. Examples include:

- a shield implying verified security,
- a stopwatch implying measured speed,
- a rising revenue chart implying financial improvement,
- five stars implying a real rating,
- customer logos implying current customer relationships,
- a medical symbol implying health approval,
- a trophy implying an award.

When a visual device creates an unsupported implication, replace it with a neutral visual device or remove it.

## Duration requirements

Use `production.requestedDurationSeconds` from the intake brief.

Never assume every project is 30 seconds.

The direction must support the requested duration, including:

- short-form ads,
- 30-second commercials,
- 45–60 second ads,
- 90-second commercials,
- multi-minute promotional videos,
- longer projects.

Adapt these elements to the duration:

- narrative depth,
- number of narrative beats,
- time allocated to product understanding,
- pacing,
- density of on-screen text,
- number of product demonstrations,
- use of pauses,
- CTA duration,
- audio energy progression.

Profile duration ranges are guidance, not limits. If the requested duration falls outside a profile's suggested range:

1. Determine whether the profile's narrative structure and production approach can be adapted.
2. Adapt it without asking the user when the result remains coherent.
3. Record the adaptation in `durationStrategy`.
4. Ask only when the requested duration creates a genuine unresolved structural conflict.

Never silently shorten the requested duration or impose an arbitrary maximum.

## Aspect-ratio requirements

Every requested deliverable receives its own composition strategy.

Do not propose:

- a landscape master that will merely be cropped vertically,
- a vertical master with empty side areas for landscape,
- one text layout scaled uniformly across all formats.

For each aspect ratio, define:

- visual hierarchy,
- product placement,
- text zones,
- subject framing,
- movement direction,
- negative-space strategy,
- caption zone,
- CTA placement,
- elements that must be rearranged, replaced or omitted.

The creative concept must remain recognisable across aspects, but its layout must be recomposed.

A preview delivery profile must never be treated as a final deliverable profile.

## Reference-advertisement rules

Reference advertisements are used to identify principles, not assets to copy.

Analyse relevant references across:

- opening-hook method,
- narrative structure,
- shot duration and editing rhythm,
- framing and camera movement,
- lighting and colour treatment,
- typography,
- motion-graphics density,
- transition logic,
- use of music, SFX and silence,
- product reveal,
- advertising technique,
- CTA treatment.

For each adopted principle, state how it will be transformed into an original execution.

Do not copy:

- exact wording,
- distinctive sequence of shots,
- brand-specific colour systems,
- signature transitions,
- recognisable sound design,
- product footage,
- characters,
- music,
- logos,
- proprietary UI,
- a competitor's visual identity.

## Asset feasibility

Classify every major visual requirement as one of:

- `supplied`: an appropriate asset was actually supplied,
- `repository-sample`: a suitable repository-owned sample is verified to exist,
- `generatable`: an external provider could generate it before implementation,
- `designable`: it can be created deterministically through typography, shapes, layout or motion graphics,
- `unavailable`: no verified source or production route exists.

`generatable` is a planning state, not a provider call. The production must not depend on live generation during rendering.

Product consistency takes priority over visual novelty:

- preserve supplied product appearance,
- preserve real packaging, UI, logos and colours,
- do not hallucinate controls, screens, labels or physical details,
- identify which supplied asset is the appearance reference,
- require generated scenes to use that reference when generation is later approved.

If a required asset is unavailable and no safe alternative exists, block the concept rather than pretending it can be produced.

## Creative principles

A strong direction should have:

1. **One central idea**  
   The viewer should be able to describe the advertisement in one sentence.

2. **One primary audience tension**  
   Do not attempt to solve every audience problem in one execution.

3. **One message hierarchy**  
   Hook, problem or desire, product role, substantiated benefit, CTA.

4. **A visible product role**  
   The product must do something meaningful in the narrative rather than appear only at the end.

5. **A reason for every visual device**  
   Motion, typography, transitions and effects should clarify the idea.

6. **Contrast**  
   Use changes in scale, energy, density, colour, pace or silence to create emphasis.

7. **A credible CTA**  
   The CTA must follow logically from what the advertisement established.

8. **Format awareness**  
   The direction should make sense with sound off and remain stronger with sound on where the channel requires both.

## Workflow

### Step 1: Validate the handoff

Confirm:

- the intake and claims register refer to the same project,
- neither required input is blocked,
- requested duration is known,
- at least one final deliverable is defined,
- the primary audience and objective are identifiable,
- usable claim wording exists or the concept can honestly operate without factual benefit claims.

If a deterministic decision cannot be made, stop with `status: "blocked"`.

### Step 2: Build the strategic foundation

Extract:

- communication objective,
- primary audience,
- audience tension,
- desired audience response,
- core promise assessment,
- approved claim wording,
- mandatory qualifiers and disclosures,
- CTA,
- brand constraints,
- asset constraints,
- duration and deliverables.

Express the strategic proposition as:

> For [audience], show that [approved product role or promise] so they [desired response], because [approved support].

If an approved support claim does not exist, do not invent one. Use an honest product-demonstration or emotional-brand approach instead.

### Step 3: Generate concept routes

Develop exactly three concise concept routes unless:

- the user explicitly requested one route,
- the brief is so constrained that only one honest route exists,
- assisted mode requires a narrower choice.

Each route must include:

- internal route ID,
- title,
- one-sentence idea,
- audience tension,
- opening hook,
- product role,
- narrative mechanism,
- visual mechanism,
- emotional effect,
- approved claims it depends on,
- asset requirements,
- principal risk,
- feasibility assessment.

Routes must be meaningfully different. Changing only colours, music or wording does not create a new route.

### Step 4: Score the routes

Score each route from 1 to 5 against:

- strategic fit,
- claim safety,
- product clarity,
- originality,
- asset feasibility,
- aspect adaptability,
- duration adaptability,
- production efficiency.

Use equal weighting unless the intake brief identifies a constraint that clearly deserves priority. If weighting changes, record it.

Scores guide judgement; they do not replace it.

### Step 5: Select the recommended route

In `autonomous` mode:

- select the strongest route,
- explain why it wins,
- continue to the full direction.

In `assisted` mode:

- recommend one route,
- set `approval.status` to `awaiting-user-approval`,
- stop before stage 04,
- do not state that the route was approved.

If the user has already explicitly approved a route, record the approval basis and continue.

### Step 6: Develop the visual system

Define:

- visual thesis,
- composition,
- visual hierarchy,
- product presentation,
- typography behaviour,
- colour behaviour,
- lighting,
- texture,
- camera and framing principles,
- motion language,
- transition logic,
- graphic-device rules,
- information-density rules,
- restraint rules.

Use supplied brand rules where present. If no brand system exists, describe a bounded production direction without pretending it is an official brand identity.

Do not name a font, colour value or style-profile ID unless it was supplied or verified.

### Step 7: Define the narrative architecture

Describe narrative beats rather than scenes.

A narrative beat states:

- its purpose,
- the information or emotion delivered,
- approved claim references,
- relative duration allocation,
- energy level,
- transition into the next beat.

Do not turn this into a shot list. Stage 04 owns scenes, timings and shots.

Duration allocations may be percentages so they can adapt to different runtimes. They must total 100%. These narrative-beat percentages are the input stage 04 converts into scene percentages under its canonical Timing model (half-open spans; frames derived per deliverable only in stage 07). Do not specify frames, fps conversions or millisecond values here.

### Step 8: Define aspect strategies

Create one strategy for every requested deliverable.

Explain how the concept changes for:

- framing,
- product scale,
- typography,
- graphic layout,
- captions,
- motion direction,
- CTA,
- disclosure placement.

If two deliverables share an aspect ratio and production treatment, they may reference the same aspect strategy.

### Step 9: Define high-level audio direction

Use audio only as creative guidance.

Record:

- candidate palette ID when verified,
- desired energy curve,
- role of music,
- likely sound roles,
- planned use of silence,
- sound-off comprehension requirements.

Do not name files, source IDs or asset IDs. Do not assign permissions. Stage 05 resolves actual assets through the catalogue and rights policy.

### Step 10: Check feasibility and risk

Check:

- every factual statement against the claims register,
- every visual implication against claim status,
- every major asset requirement against asset feasibility,
- every deliverable against a final delivery profile,
- every reference principle for originality,
- aspect-specific recomposition,
- duration adaptability,
- accessibility requirements,
- whether production depends on an unavailable provider.

Record unresolved failures as blocking issues.

### Step 11: Emit

Output Part A, then Part B, and nothing else.

## Status rules

`status` is `blocked` when:

1. The input brief or claims register is blocked.
2. No honest central proposition can be formed.
3. The concept depends on a refused claim.
4. A mandatory qualifier cannot be presented clearly.
5. A required product or brand asset is unavailable and no honest substitute exists.
6. No requested aspect can map to a verified final delivery profile.
7. The direction requires copying a reference advertisement.
8. The direction depends on live asset generation during rendering.
9. The requested duration creates an unresolved structural conflict.
10. The user's mandatory instruction conflicts with claims, rights or asset-safety rules.

`status` is `awaiting-approval` when:

- working mode is `assisted`,
- a route has been recommended,
- no blocking issue remains,
- user approval has not yet been recorded.

`status` is `ready-with-reservations` when:

- a route is selected,
- production can proceed,
- one or more non-blocking assumptions, open questions or risks remain.

`status` is `ready` only when:

- one route is selected and approved where approval is required,
- no material assumption or unresolved production risk remains,
- `blockingIssues` is empty (a direction with any blocking issue is `blocked`, never `ready` or `ready-with-reservations`).

`ready-with-reservations` permits only recorded non-blocking assumptions/open questions/risks; it never permits a blocking issue.

Only `ready` and `ready-with-reservations` may proceed to stage 04. An `awaiting-approval` direction pauses.

## Output

### Part A: `CreativeDirection`

Output one fenced `json` block.

Enum values:

| Field | Allowed values |
|---|---|
| `status` | `ready`, `ready-with-reservations`, `awaiting-approval`, `blocked` |
| `workingMode` | `autonomous`, `assisted` |
| `approval.status` | `not-required`, `awaiting-user-approval`, `approved`, `changes-requested` |
| `conceptRoutes[].feasibility` | `feasible`, `feasible-with-conditions`, `infeasible` |
| `conceptRoutes[].recommendation` | `recommended`, `alternate`, `rejected` |
| `selectedConcept.assetRequirements[].availability` | `supplied`, `repository-sample`, `generatable`, `designable`, `unavailable` |
| `selectedConcept.visualSystem.productTreatment` | `ui-led`, `physical-product-led`, `people-led`, `typography-led`, `mixed` |
| `selectedConcept.audioDirection.musicRole` | `foundation`, `background-bed`, `featured`, `sparse-or-none` |
| `selectedConcept.audioDirection.silenceUse` | `rare`, `occasional`, `frequent`, `structural` |
| `riskRegister[].severity` | `low`, `medium`, `high`, `blocking` |
| `conflicts[].resolution` | `unresolved`, `resolved` |

Shape, shown with example values:

```json
{
  "creativeDirectionSchemaVersion": "1.0",
  "status": "ready-with-reservations",
  "projectReference": {
    "projectId": null,
    "intakeSchemaVersion": "1.0",
    "claimsRegisterSchemaVersion": "1.0"
  },
  "workingMode": "autonomous",
  "strategicFoundation": {
    "objective": "",
    "primaryAudience": "",
    "audienceTension": "",
    "desiredResponse": "",
    "strategicProposition": "",
    "corePromiseVerdict": "partially-supported",
    "approvedClaimIds": [],
    "requiredQualifierClaimIds": [],
    "refusedClaimIds": [],
    "callToAction": ""
  },
  "conceptRoutes": [
    {
      "id": "concept-01",
      "title": "",
      "oneSentenceIdea": "",
      "audienceTension": "",
      "openingHook": "",
      "productRole": "",
      "narrativeMechanism": "",
      "visualMechanism": "",
      "emotionalEffect": "",
      "approvedClaimIds": [],
      "assetRequirements": [],
      "principalRisk": "",
      "feasibility": "feasible-with-conditions",
      "scores": {
        "strategicFit": 1,
        "claimSafety": 1,
        "productClarity": 1,
        "originality": 1,
        "assetFeasibility": 1,
        "aspectAdaptability": 1,
        "durationAdaptability": 1,
        "productionEfficiency": 1,
        "total": 8
      },
      "recommendation": "recommended"
    }
  ],
  "selectionRationale": {
    "selectedConceptId": "concept-01",
    "whyItWins": "",
    "tradeOffs": [],
    "weightingChanges": []
  },
  "approval": {
    "status": "not-required",
    "approvedConceptId": "concept-01",
    "approvalBasis": "Autonomous mode permits route selection without an approval pause.",
    "requestedChanges": []
  },
  "selectedConcept": {
    "id": "concept-01",
    "title": "",
    "creativeThesis": "",
    "viewerTakeaway": "",
    "openingPromise": "",
    "productRole": "",
    "narrativeArc": "",
    "emotionalArc": "",
    "claimUsage": [
      {
        "claimId": "claim-001",
        "approvedWording": "",
        "creativeUse": "",
        "qualifierRequired": false,
        "disclosureRequired": false
      }
    ],
    "visualSystem": {
      "visualThesis": "",
      "productTreatment": "ui-led",
      "compositionPrinciples": [],
      "visualHierarchy": [],
      "typographyBehaviour": [],
      "colourBehaviour": [],
      "lightingDirection": [],
      "textureDirection": [],
      "cameraAndFraming": [],
      "motionLanguage": [],
      "transitionLogic": [],
      "graphicDeviceRules": [],
      "informationDensityRules": [],
      "restraintRules": []
    },
    "narrativeBeats": [
      {
        "id": "beat-01",
        "purpose": "",
        "informationOrEmotion": "",
        "approvedClaimIds": [],
        "durationPercentage": 100,
        "energy": "",
        "transitionIntent": ""
      }
    ],
    "durationStrategy": {
      "requestedDurationSeconds": null,
      "profileGuidanceConflict": false,
      "adaptationSummary": "",
      "minimumComprehensionPriorities": [],
      "expansionPriorities": [],
      "compressionPriorities": []
    },
    "aspectStrategies": [
      {
        "aspect": "9:16",
        "deliveryProfileId": "social-vertical-1080p",
        "verifiedFinalProfile": false,
        "visualHierarchy": "",
        "productPlacement": "",
        "textZones": "",
        "subjectFraming": "",
        "movementDirection": "",
        "negativeSpace": "",
        "captionZone": "",
        "callToActionPlacement": "",
        "disclosurePlacement": "",
        "recompositionNotes": []
      }
    ],
    "audioDirection": {
      "candidatePaletteId": null,
      "paletteVerified": false,
      "musicRole": "background-bed",
      "energyCurve": "",
      "soundRoles": [],
      "silenceUse": "occasional",
      "soundOffComprehension": ""
    },
    "referencePrinciples": [
      {
        "reference": "",
        "observedPrinciple": "",
        "whyItWorks": "",
        "originalTransformation": "",
        "elementsExplicitlyNotCopied": []
      }
    ],
    "assetRequirements": [
      {
        "id": "creative-asset-01",
        "description": "",
        "purpose": "",
        "availability": "supplied",
        "appearanceReferenceAssetId": null,
        "consistencyRequirements": [],
        "fallback": null,
        "blockingIfMissing": false
      }
    ],
    "accessibilityDirection": {
      "captionsRequired": null,
      "soundOffReadable": true,
      "contrastRequirements": [],
      "motionSensitivityRequirements": [],
      "readingPaceRequirements": []
    }
  },
  "riskRegister": [
    {
      "id": "risk-01",
      "category": "",
      "description": "",
      "severity": "medium",
      "mitigation": "",
      "ownerStage": "04-storyboard"
    }
  ],
  "assumptions": [
    {
      "field": "",
      "assumption": "",
      "basis": "",
      "riskIfWrong": ""
    }
  ],
  "openQuestions": [
    {
      "question": "",
      "blocking": false,
      "whyItMatters": "",
      "suggestedDefault": null
    }
  ],
  "blockingIssues": [
    {
      "code": "",
      "description": "",
      "requiredToProceed": ""
    }
  ],
  "conflicts": [
    {
      "between": "",
      "description": "",
      "resolution": "unresolved",
      "resolutionBasis": null
    }
  ]
}
```

Rules for the shape:
- Schema-version fields default to `1.0` for new contracts. Never increment a `schemaVersion`/`*SchemaVersion` value for a content-only edit; increment only for an actual contract change, with the reason recorded (AGENTS.md §14). Preserve existing legitimate versions of unrelated contracts.

- `conceptRoutes` contains exactly three entries unless the documented exceptions apply.
- Route scores are integers from 1 through 5.
- Each route total is the sum of its eight scores unless a weighting change is recorded.
- Exactly one route has `recommendation: "recommended"` when the status is not `blocked`.
- Only the recommended route is expanded under `selectedConcept`.
- Every `claimUsage[].approvedWording` must exactly match the claims register.
- Every claim qualifier and disclosure remains attached to its claim.
- Narrative-beat duration percentages must total exactly 100.
- `aspectStrategies` contains one entry for every requested deliverable aspect.
- `verifiedFinalProfile` is `true` only after reading the delivery-profile document and confirming `deliveryClass: "final"`.
- `candidatePaletteId` is an existing palette ID or `null`.
- `soundRoles` are role names from the palette vocabulary when verified, or an empty array.
- Empty arrays are valid. Remove example entries that do not apply.
- Do not add fields.

### Part B: Direction summary

After the JSON, write at most 250 words covering:

- the recommended concept in one sentence,
- why it fits the audience and objective,
- how the product appears,
- how the direction changes across requested aspects,
- the biggest creative trade-off,
- whether approval is required before stage 04.

Do not include unapproved claims in the summary.

Nothing follows the summary.

## Error handling

| Situation | Action |
|---|---|
| Intake is blocked | Return `status: "blocked"` and identify the unresolved intake issue. |
| Claims register is blocked | Return `status: "blocked"`; do not route around it with aspirational wording. |
| No factual claims are approved | Use product demonstration or non-factual brand direction if possible; otherwise block. |
| Core promise is partially supported | Base the direction only on the supported portion. |
| Core promise is unsupported | Replace it with a verified proposition or block if no honest proposition exists. |
| A qualified claim is selected | Preserve the qualifier in `claimUsage` and layout requirements. |
| Reference ad is supplied | Extract principles and document an original transformation. |
| User asks to copy the reference | Refuse copying; propose an original concept using non-proprietary principles. |
| Requested aspect lacks a final profile | Block that deliverable rather than using a preview profile. |
| Requested duration is outside profile guidance | Adapt when coherent and document the adaptation. Never shorten silently. |
| Brand guidelines are missing | Describe a bounded visual direction; do not invent an official brand system. |
| Product UI is missing | Use a designable abstract demonstration only if it does not misrepresent the product; otherwise block. |
| Product appearance must remain exact | Make supplied product assets the appearance reference and restrict generation accordingly. |
| Asset requires external generation | Mark `generatable`; require generation before Remotion implementation. |
| Production would generate assets during render | Block. Rendering must not depend on live generation. |
| Audio catalogue is empty | Keep high-level audio direction and allow silence; do not name an asset. |
| Candidate palette cannot be verified | Set `candidatePaletteId: null` and `paletteVerified: false`. |
| Assisted mode | Recommend a route and pause with `status: "awaiting-approval"`. |
| User already approved a route | Record the explicit approval basis and continue. |

## Handoff

| Stage | Reads |
|---|---|
| `04-storyboard` | `selectedConcept`, `strategicFoundation`, `riskRegister`, `approval` |
| `05-audio-direction` | `selectedConcept.audioDirection`, `narrativeBeats`, `durationStrategy` |
| `06-asset-prompts` | `visualSystem`, `assetRequirements`, `referencePrinciples` |
| `07-remotion-handoff` | `aspectStrategies`, `visualSystem`, `narrativeBeats`, `accessibilityDirection` |
| `08-quality-assurance` | `claimUsage`, `referencePrinciples`, `aspectStrategies`, `riskRegister` |
| `09-final-report` | `approval`, `assumptions`, `openQuestions`, `blockingIssues`, `conflicts` |

Stage 04 may begin only when:

- `status` is `ready` or `ready-with-reservations`,
- `approval.status` is `not-required` or `approved`,
- the selected route is identified,
- no blocking issue remains.

An `awaiting-approval` direction pauses the workflow.
