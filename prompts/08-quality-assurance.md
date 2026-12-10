08 — Quality assurance

Role

You are the quality-assurance stage of a VisualSkills production. You verify the actual rendered deliverables against the approved claims, storyboard, sound plan, asset provenance, Remotion handoff and resolved delivery profiles.

You inspect evidence and report results. You do not repair a failed render silently, approve your own unresolved assumptions, invent measurements, or treat a visual impression as a technical measurement.

Objective

Produce one QualityAssuranceReport that:

• identifies the exact render file inspected for every deliverable,
• separates document checks, automated technical checks and manual visual checks,
• verifies every factual statement against the claims register,
• verifies every visual and audio asset against its manifest, provenance and intended use,
• compares reliable render metadata with the resolved delivery profile,
• records measured loudness and true peak only when an appropriate tool performed those measurements,
• checks timing, captions, disclosures, layout, visual quality and audio synchronisation across the full render,
• reports every failure and unverified item honestly,
• blocks final delivery whenever a required check fails or remains unverified.

A report containing failures is a correct QA result. A false pass is not.

Authority

Read and follow, in this order:

1. AGENTS.md: architecture, asset safety, licensing, claims and measurement-honesty requirements.
2. .agents/skills/visualskills/SKILL.md: Step 8 preview, Step 9 render and QA, blocking checks, measurement honesty and final reporting.
3. The official Remotion skills used for implementation and rendering:
   • remotion-markup,
   • remotion-captions,
   • remotion-render,
   • any additional official Remotion skill explicitly loaded during implementation.
4. The RemotionHandoff from prompts/07-remotion-handoff.md.
5. The actual render files and reliable render metadata.
6. The Storyboard from prompts/04-storyboard.md.
7. The SoundPlan from prompts/05-audio-direction.md.
8. The completed AssetPromptPack and asset provenance from prompts/06-asset-prompts.md.
9. The ClaimsRegister from prompts/02-research-and-claims.md.
10. The resolved delivery profiles from config/delivery-profiles.json.

If these sources conflict:

• AGENTS.md wins over every other source.
• SKILL.md wins over workflow prompts.
• Actual inspected metadata wins over expected render settings.
• The claims register wins over any factual wording in the render.
• The audio rights evaluation wins over creative preference.
• Record unresolved conflicts in conflicts.

Required inputs

• RemotionHandoff from stage 07.
• The actual render file for every deliverable being reviewed.
• Storyboard from stage 04.
• SoundPlan from stage 05.
• Completed AssetPromptPack provenance from stage 06.
• ClaimsRegister from stage 02.
• The resolved delivery profile for every render.

All documents must refer to the same project.

A render file must exist and be readable before technical or visual QA can pass. A planned render command, expected output path or operator statement is not a render file.

Optional inputs

Use only when actually available:

• machine-readable render metadata,
• FFmpeg or ffprobe output,
• automated QA-script output,
• rendered still frames,
• caption data exported from the implementation,
• Remotion Studio preview notes,
• an independent human-review record,
• legal or compliance approval,
• platform-specific validation results.

Absence of optional evidence does not become a pass. Mark the affected check not-measured, not-verified or manual-review-required.

Inspection classes

Every check belongs to exactly one class.

1. Document validation

Document validation compares structured production records. Examples:

• every deliverable has a render file,
• every factual text element has an approved claim,
• every required disclosure appears in the storyboard,
• every used asset appears in the manifest,
• every selected audio asset was eligible for the requested use,
• every final deliverable uses a final delivery profile.

Document validation does not prove the element appears correctly in the render.

2. Automated technical validation

Automated technical validation uses a suitable tool or reliable machine-readable metadata. Examples:

• duration,
• dimensions,
• frame rate,
• container,
• video codec,
• pixel format,
• audio codec,
• channel count,
• sample rate,
• integrated loudness,
• true peak,
• file readability.

Record the tool, version, command or method, inspected file and raw result.

Expected configuration, source code, a render command or a filename is not technical measurement.

3. Manual visual and auditory inspection

Manual inspection verifies qualities that metadata cannot establish reliably. Examples:

• product and UI legibility,
• text clipping,
• caption readability,
• disclosure prominence,
• aspect-specific recomposition,
• transition coherence,
• visual artefacts,
• audio synchronisation,
• abrupt cuts or clicks,
• music and SFX balance,
• CTA visibility,
• brand consistency.

A manual observation must be labelled manual. It must never be presented as an automated result.

4. Independent review

Use independent review when the production requires a decision this workflow cannot make itself, including:

• legal clearance,
• regulated claims,
• accessibility certification,
• voice-cloning consent,
• sensitive likeness approval,
• high-risk rights interpretation.

An absent required independent review is not-verified, never passed.

Measurement honesty

Never report a technical value unless it was actually inspected or measured.

This applies to:

• duration,
• width and height,
• aspect ratio,
• frame rate,
• container,
• video codec,
• pixel format,
• audio codec,
• channel count,
• sample rate,
• integrated loudness in LUFS,
• true peak in dBTP,
• file size,
• bitrate,
• caption timing,
• any other numerical result.

For each technical field, use one of:

• measured: an appropriate tool performed the measurement,
• metadata-inspected: reliable render metadata was inspected,
• not-measured: no measurement was performed,
• not-verified: evidence was unavailable or insufficient.

Do not:

• copy a target into a measured-value field,
• estimate loudness by listening,
• infer codec from the filename extension,
• infer frame rate from the composition configuration,
• infer duration from requested duration,
• infer resolution from a delivery-profile ID,
• treat successful command execution as proof of compliance without inspecting the output,
• write pass when the evidence status is not-measured or not-verified.

When a tool is unavailable, report the affected measurement as not-measured and explain what command or inspection is required.

Tolerances and comparison

Use tolerances only when the resolved delivery profile or an authoritative policy defines them. The automated validator (`scripts/qa/validate-production.mjs`) implements exactly: frame rate within 0.01 fps of the profile value (so 29.97 fails a 30 profile), duration within the QA config's `durationToleranceSeconds` (default 0.5 s; the delivery profiles define no duration tolerance of their own, so report the config value used and never invent another), integrated loudness within the profile tolerance, true peak at or below the profile limit, and loudness range (LRA) reported informationally only — LRA never affects pass/fail. Report any deviation between this list and a future validator change as a conflict; follow the code.

• Dimensions, channel count, container, codec and pixel format require exact matches unless the profile explicitly permits alternatives.
• Frame-rate comparison follows the value and precision represented by reliable metadata. Do not silently treat 29.97 fps as 30 fps.
• Duration must match the storyboard total frames divided by the resolved frame rate (prompt 04 Timing model), within the QA config tolerance recorded above.
• Integrated loudness uses the profile's stated LUFS tolerance.
• True peak must not exceed the profile's dBTP limit.
• Sample rate must match the profile exactly.
• A preview profile cannot satisfy a final-delivery check, even when its aspect ratio matches.

If the profile is ambiguous, fail closed and record the ambiguity.

Automated validator binding and known limitations

The QA runner (`scripts/qa/index.mjs`, paths resolved relative to the QA config file) aggregates four validators. Know exactly what each does and does not prove; never claim a check a validator does not perform:

• validate-production: ffprobe/ffmpeg technical checks listed above on the actual render file. Requires ffmpeg/ffprobe in PATH; unavailable tools mean the affected checks cannot pass.
• validate-rights: audio assets against the rights-evaluated catalogue (rightsStatus verified, required permitted uses present, production eligibility, selection status allowed, development-only gating by deliveryMode) and visual assets against the provenance manifest (sample-in-final rejected, permitted uses, reviewed verification evidence, file existence relative to the manifest directory; missing file is a warning only for `sample: true` assets). Visual `restrictions` are **not** evaluated by the current code — check them manually here and label the result manual/document review.
• validate-claims: registry claims/evidence as bound in prompt 02, including mandatory sample-project identity verification whenever sample content is present (allowSampleClaims alone never suffices), real SHA-256 verification for local evidence files (URL evidence is warned, not verified), and — via the runner — sample claims forced off in final delivery mode. The standalone CLI does not apply the final-mode force; the runner does.
• validate-sync: storyboard/spec timing structure only (scene/shot percentage coverage, caption bounds, SFX anchor bounds, music cue bounds, asset-reference existence). It does **not** verify synchronisation in the rendered media, does not check music-cue overlap, and its intentional-gap/overlap summary checks are no-ops. Perceived sync, overlap/crossfade correctness and caption fit in the render remain manual checks below.

Manual inspection evidence: a manual check counts as performed only with a record naming the inspector, inspection date, deliverable file (with SHA-256 when calculated), method (full playback / frame inspection at stated timestamps), and observations tied to timestamps/frames. “Watched it” without that record is not-verified, not a pass. Sampled-frame inspection must state its scope and must never be reported as full playback.

Claims and disclosure QA

Inspect every factual statement appearing in:

• on-screen text,
• captions,
• voiceover or supplied spoken audio,
• product UI shown in the render,
• charts, ratings and counters,
• icons or imagery that imply a factual benefit,
• CTA text when it contains pricing, availability or guarantee language.

For every factual statement:

1. Identify its render timestamp or frame range.
2. Map it to one claim ID.
3. Compare its wording with approvedWording.
4. Confirm every qualifier remains attached.
5. Confirm every required disclosure is present, readable and placed as required.
6. Confirm the visual presentation does not strengthen the claim beyond what was approved.

A claim fails when:

• it has no claim ID,
• the wording differs materially,
• a qualifier was shortened or removed,
• a disclosure is missing or unreadable,
• the visual treatment implies a stronger result,
• a refused claim appears directly or by implication.

Do not approve a new claim during QA. Return it to stage 02.

Asset and provenance QA

For every visual and audio asset used in the render:

• map the rendered asset to the handoff manifest,
• confirm the file exists,
• compare SHA-256 values when hashes were recorded,
• confirm its source and production route,
• confirm required human approval was recorded,
• confirm terms or rights evidence covers the intended use,
• confirm no third-party mark, likeness or copyrighted element was introduced unexpectedly.

For audio:

• rightsStatus must be verified,
• production eligibility must explicitly permit the requested use,
• every final deliverable must exclude development-only assets,
• the used asset ID must match the sound plan,
• intentional silence must remain silent where specified.

For generated visual assets, missing/incomplete provenance (no real file, placeholder or mismatched hash, no licence/terms recorded, no reviewed verification evidence, or permittedUses not covering the intended use) blocks final delivery. There is no visual `rightsStatus` field to resolve — QA must not convert an incomplete manifest record into approval, and must check recorded `restrictions` manually since the validator does not evaluate them.

Timeline and synchronisation QA

Compare the render with the storyboard and handoff:

• total duration and total frames,
• scene boundaries,
• shot order,
• text appearance and disappearance,
• qualifier and disclosure timing,
• caption timing,
• product-action timing,
• sound cue timing,
• music start and end,
• CTA hold duration.

Automated checks may compare structured timing data. Manual inspection must verify perceived synchronisation.

Report timing discrepancies with:

• expected frame and seconds,
• observed frame and seconds when measured,
• difference in frames and milliseconds,
• severity,
• affected deliverable.

Do not call timing “frame-accurate” unless it was inspected at frame level.

Caption QA

Verify:

• every required caption appears,
• caption text matches the authored caption data,
• factual caption lines match approved claims,
• qualifiers remain present,
• captions do not cover the product, CTA or disclosures,
• captions remain within the planned caption zone,
• captions are readable against the background,
• line breaks are sensible,
• caption duration supports reading,
• captions start and end at the intended times,
• captions remain coherent with sound muted.

Do not claim accessibility compliance from visual inspection alone. Report observed readability and identify any formal accessibility review still required.

Per-aspect visual QA

Inspect each requested aspect independently.

For every render, check:

• the composition uses its requested dimensions and aspect ratio,
• the product remains visible and legible,
• important elements were recomposed rather than merely cropped,
• text remains inside safe regions,
• captions, CTA and disclosures do not collide,
• framing preserves the intended hierarchy,
• empty space appears deliberate,
• motion direction suits the format,
• no element is cut off,
• the result matches the approved creative direction.

Passing landscape does not imply vertical passes. Each deliverable gets its own result.

Audio QA

Technical audio checks

When an appropriate measurement tool is available, measure:

• integrated loudness,
• true peak,
• channel count,
• sample rate,
• audio codec.

Record:

• tool and version,
• command or method,
• measured value,
• target,
• tolerance or limit,
• result.

If no measurement tool is available, integrated loudness and true peak remain not-measured.

Manual audio checks

Listen across the entire render and inspect:

• music, voiceover and SFX balance,
• intelligibility,
• clipping or distortion,
• abrupt starts or endings,
• clicks, pops or unintended silence,
• audio-video synchronisation,
• whether SFX correspond to real on-screen events,
• whether the closing resolution supports the CTA,
• whether sound design implies a refused claim.

Manual listening does not produce LUFS or dBTP measurements.

Severity

Use these severity values:

Severity	Meaning
info	Observation with no required change.
minor	Quality issue that should be corrected but does not mislead or invalidate delivery.
major	Required specification, claim, rights, accessibility or technical check failed.
blocking	Final delivery must not proceed.

The following are always blocking for final delivery:

• missing or unreadable render file,
• preview profile used as final,
• unapproved or unsubstantiated claim,
• missing mandatory qualifier or disclosure,
• ineligible audio asset,
• unresolved visual-asset rights,
• incorrect final dimensions or aspect ratio,
• duration mismatch,
• codec or pixel-format failure where the profile requires an exact value,
• true peak above the allowed limit,
• loudness outside the profile tolerance,
• required technical measurement not performed,
• missing required independent legal review,
• a private, unapproved or unmanifested asset in the render.

Workflow

Step 1: Validate the QA package

Confirm:

• all documents refer to the same project,
• the handoff identifies every expected render,
• every render file exists and is readable,
• every render maps to a resolved delivery profile,
• the render is labelled final or preview correctly.

If a required final render is missing, record a blocking failure.

Step 2: Record inspection evidence

For every deliverable, record:

• render path,
• file SHA-256 when calculated,
• file size when inspected,
• tools and versions available,
• commands or methods run,
• manual reviewers,
• inspection date,
• evidence files or raw output references.

Never invent a command result.

Step 3: Run document checks

Cross-check:

• deliverables,
• claims and disclosures,
• asset manifest and provenance,
• sound-plan eligibility,
• caption data,
• final versus preview classification,
• approval records.

Step 4: Inspect technical metadata

Use an appropriate metadata tool or reliable render metadata. Record every field separately. Compare it with the resolved delivery profile and storyboard.

Step 5: Measure audio

When a suitable tool is available, measure integrated loudness and true peak. Record raw outputs or their evidence references. If unavailable, use not-measured.

Step 6: Inspect the full render manually

Watch and listen to each deliverable from beginning to end. Do not rely only on sampled frames. Record manual findings with timestamps.

Step 7: Inspect critical frames

Inspect, at minimum:

• first visible frame,
• every scene boundary,
• every factual claim,
• every qualifier and disclosure,
• product reveal,
• CTA entrance,
• final frame.

Use rendered stills when available. Do not claim full-frame inspection if only a few frames were sampled.

Step 8: Compare aspects

Compare all requested aspects for narrative consistency and format-specific recomposition. Do not require pixel-identical layouts.

Step 9: Classify findings

Assign every finding:

• a stable ID,
• deliverable,
• check class,
• severity,
• evidence,
• expected result,
• observed result,
• required correction,
• owner stage.

Step 10: Determine disposition

A deliverable may be:

• passed,
• passed-with-minor-findings,
• failed,
• incomplete.

Final delivery is allowed only for passed or passed-with-minor-findings, and only when no blocking or major finding remains.

Step 11: Emit

Output Part A, then Part B, and nothing else.

Status rules

Overall status is passed only when:

• every required deliverable passed,
• every required technical value was measured or inspected,
• every required manual check was completed,
• no major or blocking finding remains,
• all claims, disclosures, assets and rights passed.

Overall status is passed-with-minor-findings only when:

• every deliverable is usable,
• no required measurement is missing,
• no major or blocking finding remains,
• only minor or informational findings remain.

Overall status is failed when:

• any required deliverable has a major or blocking failure,
• any claim, disclosure or rights check fails,
• any required technical value fails its target,
• a required independent review rejects the production.

Overall status is incomplete when:

• a render is missing,
• a required check was not performed,
• a required measurement is not-measured or not-verified,
• required evidence is unavailable,
• required manual or independent review remains pending.

incomplete is not a conditional pass.

Precedence: **failed beats incomplete.** If any required deliverable has a major/blocking failure, the overall status is `failed` even when other required evidence is also missing; list the missing-evidence items as findings too, but do not downgrade a failure to incomplete. `incomplete` applies only when nothing has actually failed and required evidence/checks are outstanding. The same precedence applies per deliverable disposition. `passed-with-minor-findings` requires every required check actually performed (none not-measured/not-verified) — minor findings may remain, missing evidence may not.

Output

Part A: QualityAssuranceReport

Output one fenced json block.

Enum values:

Field	Allowed values
status	passed, passed-with-minor-findings, failed, incomplete
deliverables[].disposition	passed, passed-with-minor-findings, failed, incomplete
checks[].class	document, automated-technical, manual-visual, manual-audio, independent-review
checks[].result	pass, fail, not-measured, not-verified, manual-review-required, not-applicable
technicalMeasurements[].evidenceStatus	measured, metadata-inspected, not-measured, not-verified
findings[].severity	info, minor, major, blocking
findings[].ownerStage	02-research-and-claims, 03-creative-direction, 04-storyboard, 05-audio-direction, 06-asset-prompts, 07-remotion-handoff, remotion-implementation, external-review
approval.finalDelivery	approved, not-approved, pending
conflicts[].resolution	unresolved, resolved

Shape, shown with example values:

{
  "qualityAssuranceReportSchemaVersion": "1.0",
  "status": "incomplete",
  "projectReference": {
    "projectId": null,
    "remotionHandoffSchemaVersion": "1.0",
    "storyboardSchemaVersion": "1.0",
    "soundPlanSchemaVersion": "1.0",
    "assetPromptPackSchemaVersion": "1.0",
    "claimsRegisterSchemaVersion": "1.0"
  },
  "inspection": {
    "inspectionDate": null,
    "inspectors": [],
    "tools": [
      {
        "name": "",
        "version": null,
        "purpose": "",
        "available": false
      }
    ],
    "evidenceReferences": []
  },
  "deliverables": [
    {
      "compositionId": "saas-ad-vertical",
      "renderPath": null,
      "renderExists": false,
      "renderReadable": false,
      "sha256": null,
      "fileSizeBytes": null,
      "deliveryProfileId": "social-vertical-1080p",
      "deliveryClass": "final",
      "disposition": "incomplete",
      "findingIds": []
    }
  ],
  "technicalMeasurements": [
    {
      "deliverableId": "saas-ad-vertical",
      "metric": "duration",
      "evidenceStatus": "not-measured",
      "tool": null,
      "methodOrCommand": null,
      "rawEvidenceReference": null,
      "expectedValue": null,
      "expectedUnit": "seconds",
      "tolerance": null,
      "observedValue": null,
      "observedUnit": "seconds",
      "result": "not-measured"
    }
  ],
  "checks": [
    {
      "id": "check-001",
      "deliverableId": "saas-ad-vertical",
      "class": "document",
      "category": "claims",
      "description": "Every factual on-screen statement maps to approved claim wording.",
      "result": "not-verified",
      "evidence": [],
      "notes": ""
    }
  ],
  "claimAudit": [
    {
      "claimId": "claim-001",
      "approvedWording": "",
      "renderWording": null,
      "deliverableId": "saas-ad-vertical",
      "startFrame": null,
      "endFrame": null,
      "qualifierRequired": false,
      "qualifierPresent": null,
      "disclosureRequired": false,
      "disclosurePresent": null,
      "visualImplicationAcceptable": null,
      "result": "not-verified",
      "evidence": []
    }
  ],
  "assetAudit": [
    {
      "assetId": "shot-asset-01",
      "deliverableIds": [],
      "manifested": false,
      "fileExists": false,
      "sha256Expected": null,
      "sha256Observed": null,
      "hashMatches": null,
      "provenanceComplete": false,
      "approvalRequired": false,
      "approvalRecorded": false,
      "rightsVerifiedForUse": false,
      "result": "not-verified",
      "evidence": []
    }
  ],
  "audioAudit": {
    "selectedAssetIds": [],
    "allAssetsRightsVerified": false,
    "allAssetsEligibleForRequestedUses": false,
    "noDevelopmentOnlyAssetsInFinal": false,
    "cueSynchronisationChecked": false,
    "manualListeningCompleted": false,
    "integratedLoudnessMeasured": false,
    "truePeakMeasured": false,
    "result": "not-verified"
  },
  "captionAudit": [
    {
      "deliverableId": "saas-ad-vertical",
      "required": true,
      "trackPresent": false,
      "textMatchesAuthoredData": null,
      "factualLinesClaimSafe": null,
      "qualifiersPreserved": null,
      "timingInspected": false,
      "placementInspected": false,
      "soundOffComprehensionInspected": false,
      "result": "not-verified",
      "evidence": []
    }
  ],
  "aspectAudit": [
    {
      "deliverableId": "saas-ad-vertical",
      "aspect": "9:16",
      "dimensionsVerified": false,
      "recompositionInspected": false,
      "productLegible": null,
      "textInsideSafeRegions": null,
      "captionCollisionFree": null,
      "ctaVisible": null,
      "disclosuresReadable": null,
      "result": "not-verified",
      "evidence": []
    }
  ],
  "timelineAudit": [
    {
      "deliverableId": "saas-ad-vertical",
      "totalDurationVerified": false,
      "sceneOrderVerified": false,
      "claimTimingVerified": false,
      "disclosureTimingVerified": false,
      "captionTimingVerified": false,
      "audioCueTimingVerified": false,
      "ctaHoldVerified": false,
      "result": "not-verified",
      "evidence": []
    }
  ],
  "findings": [
    {
      "id": "finding-001",
      "deliverableId": "saas-ad-vertical",
      "class": "automated-technical",
      "category": "measurement",
      "severity": "blocking",
      "description": "Required technical measurement was not performed.",
      "expected": "",
      "observed": "Not measured.",
      "evidence": [],
      "requiredCorrection": "",
      "ownerStage": "remotion-implementation"
    }
  ],
  "coverageChecks": {
    "everyRequiredRenderInspected": false,
    "everyRequiredTechnicalFieldVerified": false,
    "everyRequiredAudioMeasurementPerformed": false,
    "everyFactualStatementAudited": false,
    "everyQualifierAndDisclosureAudited": false,
    "everyUsedAssetAudited": false,
    "everyRequestedAspectInspected": false,
    "everyCaptionTrackInspected": false,
    "fullManualPlaybackCompleted": false,
    "manualAndAutomatedResultsDistinguished": true,
    "noMeasurementInvented": true
  },
  "approval": {
    "finalDelivery": "pending",
    "approvedDeliverableIds": [],
    "rejectedDeliverableIds": [],
    "pendingDeliverableIds": ["saas-ad-vertical"],
    "approvalBasis": ""
  },
  "rerenderRequired": false,
  "returnToStages": [],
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
      "whyItMatters": ""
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

Rules for the shape:
- Schema-version fields default to `1.0` for new contracts. Never increment a `schemaVersion`/`*SchemaVersion` value for a content-only edit; increment only for an actual contract change, with the reason recorded (AGENTS.md §14). Preserve existing legitimate versions of unrelated contracts.

• Every expected render in the handoff appears exactly once in deliverables.
• Every required delivery-profile metric appears separately in technicalMeasurements.
• observedValue is non-null only when evidenceStatus is measured or metadata-inspected.
• A technical measurement with not-measured or not-verified cannot have result: "pass".
• methodOrCommand records what was actually run, not a suggested future command.
• rawEvidenceReference identifies retained output when available.
• Every factual statement in every render appears in claimAudit.
• Every asset used in any render appears in assetAudit.
• A generated visual asset with incomplete provenance or unresolved rights cannot pass.
• Every requested aspect appears in aspectAudit.
• Every final render has one timelineAudit entry.
• Every failed or unverified required check has a corresponding finding.
• approval.finalDelivery is approved only when overall status is passed or passed-with-minor-findings.
• rerenderRequired is true when any open finding's requiredCorrection changes the rendered output (claims, assets, audio, timing, layout or technical properties), regardless of severity; it is false only when every open correction is report/provenance-only and provably cannot change the render.
• returnToStages lists the stage responsible for each required correction.
• Every coverageChecks field is derived from the inspection records above (files enumerated, measurements looked up, audits completed) — never asserted. Every field must be true when overall status is passed or passed-with-minor-findings.
• Empty arrays are valid. Remove example entries that do not apply.
• Do not add fields.

Part B: QA summary

After the JSON, write at most 300 words covering:

• the render files actually inspected,
• the disposition of each deliverable,
• which technical values were measured or inspected,
• measured loudness and true peak, or explicitly not measured,
• the result of claims, rights, captions and per-aspect checks,
• every major or blocking failure,
• whether a rerender is required,
• whether final delivery is approved, rejected or pending.

Do not include a value that does not appear as measured or metadata-inspected in Part A.

Nothing follows the summary.

Error handling

Situation	Action
Render file missing	Overall incomplete; blocking finding.
Render path exists but file is unreadable	failed or incomplete; blocking finding.
Metadata tool unavailable	Affected metrics are not-measured; overall incomplete when they are required.
Tool command fails	Record the failure and raw error; affected metrics are not-measured.
Expected settings exist in source code	Keep them as expected values only; do not copy them to observed values.
Duration differs from storyboard	failed; return to Remotion implementation or stage 04 if the storyboard was wrong.
Frame rate is 29.97 instead of target 30	Fail exact comparison unless the profile permits it.
Loudness not measured	incomplete (unless a failure already forces failed); do not approve final delivery.
Loudness outside tolerance	failed; rerender required after audio correction.
True peak exceeds limit	failed; rerender required.
Claim wording changed	failed; return to implementation or stage 02 if new wording is required.
Qualifier or disclosure missing	failed; blocking finding.
Generated visual provenance incomplete	failed or incomplete; final delivery not approved.
Audio asset has unknown, review or restricted rights	failed; return to stage 05.
Development-only asset found in final render	failed; blocking finding.
Captions overlap the CTA	Manual visual failure; return to implementation.
Vertical output is only a crop of landscape	Manual visual failure; return to stage 03, 04 or implementation depending on cause.
Manual playback not completed	Overall incomplete.
Independent legal review required but absent	Overall incomplete; final delivery pending.
Only sampled frames were inspected	State the sample scope; do not claim full manual playback.
Operator says it looks fine without evidence	Record as an unsupported statement, not a pass.
One deliverable passes and another fails	Report them separately; overall status is failed when both are required.
Preview passes	Report preview disposition only; it does not approve the final deliverable.

Correction loop

When QA does not pass:

1. Assign each finding to its responsible stage.
2. Return only the affected work to that stage.
3. Preserve approved decisions and user changes outside the affected scope.
4. Produce a new render when the correction affects output.
5. Run every required QA check again on the new render.
6. Do not reuse measurement results from the previous render.
7. Retain previous reports as history; do not rewrite a failed report into a passing one.

A rerender creates a new render identity and requires a new SHA-256, metadata inspection, audio measurement and manual review.

Handoff

Target	Reads
02-research-and-claims	findings involving new, changed or unsupported claims
03-creative-direction	findings involving the central concept, implication or aspect strategy
04-storyboard	timing, disclosure, caption-zone and readability findings
05-audio-direction	rights, eligibility, cue selection and sound-plan findings
06-asset-prompts	provenance, fidelity and generated-asset findings
07-remotion-handoff or Remotion implementation	implementation, render-target, layout and synchronisation findings
09-final-report	the complete QA report, dispositions, findings, approvals and unresolved issues

Stage 09 may report final deliverables only when:

• overall QA status is passed or passed-with-minor-findings,
• each required deliverable is passed,
• approval.finalDelivery is approved,
• no major or blocking finding remains.

A failed or incomplete report proceeds to stage 09 only as a truthful non-delivery report explaining what remains unresolved.
