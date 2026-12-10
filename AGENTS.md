AGENTS.md

Global development instructions for VisualSkills. Any AI agent or human contributor working in this repository must read this file first and follow it.

This file governs how VisualSkills is built. It is not the video-production workflow. The production workflow lives in the single VisualSkills skill at .agents/skills/visualskills/SKILL.md and is loaded when a user asks for commercial or marketing content.

1. What VisualSkills is

VisualSkills is an open-source, AI-powered commercial production toolkit built around Remotion.

Its purpose is to teach AI agents to produce professional commercials, advertisements, promotional videos, product videos, product reviews, explainers and other marketing content at an agency-quality standard.

VisualSkills is a production-intelligence layer. It supplies creative judgement, industry knowledge, audio intelligence, deterministic asset selection and commercial quality assurance. It delegates technical video implementation to the official Remotion Agent Skills.

VisualSkills is designed for public use, not one person's environment. It must be portable, must not depend on any private audio library and must never ship copyrighted or unlicensed assets.

2. VisualSkills versus Remotion

The official Remotion Agent Skills are installed separately in the consumer's Remotion project, for example with npx remotion skills add. They are the source of truth for technical Remotion implementation.

Remotion owns

VisualSkills must not reimplement:

• Composition and scene management.
• Timeline sequencing and timing.
• Frame-driven animation and interpolation.
• Audio and video playback and placement.
• Caption and subtitle processing and rendering.
• Effects, transitions and colour correction.
• Parameterised compositions and Zod-backed props.
• Rendering, stills and frame inspection.
• Remotion Studio workflows.
• FFmpeg and silence-detection guidance supplied by Remotion.
• Other technical capabilities already covered by an installed official Remotion skill.

VisualSkills owns

VisualSkills is responsible for:

• Brief understanding and creative direction.
• Advertising strategy and storytelling.
• Storyboard and shot planning as structured production data.
• Industry-specific production knowledge through profiles.
• Video-type production knowledge through profiles.
• Music and sound-effect intelligence through searchable, rights-aware catalogues.
• Deterministic asset selection before rendering.
• Provider-neutral prompts for image and video generation.
• Commercial quality assurance covering claims, rights, audio, synchronisation and delivery requirements.
• Coordination between the brief, profiles, assets, production plan and official Remotion skills.

No-duplication rule

If a capability already exists in the official Remotion skills, VisualSkills must use it rather than rebuild it.

Before adding any runtime component, an agent must:

1. Audit the relevant installed Remotion skills.
2. Identify the concrete production requirement.
3. Show why existing Remotion guidance or components do not satisfy it.
4. Document the gap and proposed scope.
5. Obtain approval before implementation.

Runtime code is not justified merely because it might be useful later.

3. Architecture fixed for v1

VisualSkills is deliberately lean: one skill, supported by data, templates and deterministic scripts.

VisualSkills/
├── AGENTS.md
├── README.md
├── LICENSE
├── ASSET-LICENSES.md
├── visualskills.config.example.json
├── .gitignore
│
├── .agents/
│   └── skills/
│       └── visualskills/
│           └── SKILL.md
│
├── prompts/
├── profiles/
│   ├── industries/
│   ├── video-types/
│   ├── styles.json
│   ├── aspects.json
│   └── profile.schema.json
│
├── config/
│   ├── delivery-profiles.json
│   └── audio-policy.json
│
├── audio/
│   ├── palettes.json
│   └── catalog/
│       ├── sfx.json
│       ├── music.json
│       └── duplicates.json
│
├── runtime/
├── scripts/
│   ├── audio/
│   └── qa/
│
└── examples/
    ├── sample-audio/
    ├── profiles/
    └── sample-saas-ad/

The files under audio/catalog/ are generated and rebuildable. They are not source audio and must not be treated as permanent hand-maintained data.

The runtime/ directory may remain empty. Do not add a runtime manifest, runtime source directory or synchronisation system until at least one runtime helper has been justified and created.

One-skill rule

There is exactly one VisualSkills skill:

.agents/skills/visualskills/SKILL.md

Do not create a skill for every workflow, prompt, industry or video type.

A second skill is justified only when a workflow:

• Can be invoked independently of video production.
• Has a distinct trigger.
• Is too substantial to remain in the main orchestrator.
• Cannot be represented more clearly as a prompt, profile or script.
• Has received explicit approval.

Data over code

Industries, video types, creative styles and aspect ratios are data profiles, not separate skills or pipelines.

Adding a category should normally mean adding or editing profile data, not creating a new implementation.

Scripts for deterministic operations

Anything that must be exact and repeatable belongs in a tested script. Examples include:

• Building audio catalogues.
• Analysing audio.
• Searching catalogues.
• Resolving assets deterministically.
• Validating production specifications.
• Checking render properties.
• Verifying audio delivery targets.

The same inputs, configuration, catalogue and seed must produce the same result.

4. Directory and file conventions

Skill

The only VisualSkills skill is:

.agents/skills/visualskills/SKILL.md

Its frontmatter name must match the directory name: visualskills.

Keep the skill concise. It should point to prompts, profiles, configuration and scripts rather than duplicating their full contents.

Prompts

Prompt templates use this naming convention:

prompts/NN-name.md

Each prompt must define:

• Purpose.
• Required inputs.
• Optional inputs.
• Output format.
• Quality requirements.
• Safety and claim rules.
• Anti-patterns.
• Conditions under which the prompt should not be used.

Profiles

Profiles use these locations:

profiles/industries/<id>.json
profiles/video-types/<id>.json
profiles/styles.json
profiles/aspects.json
profiles/profile.schema.json

Each individual profile ID must be stable. For files containing one profile, the profile ID must match the filename stem.

Profiles must validate against the relevant schema before use.

Configuration

Shared configuration belongs only under config/:

config/delivery-profiles.json
config/audio-policy.json

delivery-profiles.json defines configurable delivery requirements such as:

• Target integrated loudness.
• Loudness tolerance.
• Maximum true peak.
• Frame-rate constraints.
• Resolution constraints.
• Codec or container expectations where applicable.

audio-policy.json defines:

• Default selection status.
• Default rights status.
• Category exclusions.
• Restricted categories.
• Allowed selection statuses.
• Required permitted uses.
• Review requirements.
• Provenance requirements.
• Development-only candidate rules.

Do not duplicate these policies under audio/, profiles/ or a skill.

Audio intelligence

Audio-specific data belongs under audio/:

audio/palettes.json
audio/catalog/sfx.json
audio/catalog/music.json
audio/catalog/duplicates.json

palettes.json defines reusable sonic directions and search preferences.

Files under audio/catalog/ are generated, project-local and rebuildable. Public repository examples may contain sample catalogue output only when it references bundled, clearly licensed sample assets.

Scripts

Scripts are grouped by purpose:

scripts/audio/
scripts/qa/

Node is the default implementation environment.

Use Python for audio or media analysis only when a concrete capability or dependency makes it the better choice. Before introducing Python:

1. Identify the required capability.
2. Confirm that Node and existing project dependencies do not provide a practical implementation.
3. Document the Python version and dependencies.
4. Document installation for Linux, macOS and Windows.
5. Add compatibility tests or fixtures.
6. Keep the Python boundary narrow and exchange structured data such as JSON.

Do not introduce both Node and Python implementations for the same operation without a demonstrated need.

Runtime

The runtime/ directory is reserved for minimal VisualSkills-specific helpers that Remotion genuinely lacks.

It may remain empty.

Do not create any of the following while runtime is empty:

• runtime/src/.
• runtime/manifest.json.
• Runtime synchronisation scripts.
• Generic scene libraries.
• Generic audio players.
• Generic caption components.
• Generic sequencing, animation, transition or effects wrappers.

If a runtime helper is approved and created, introduce only the files needed for that helper. Add a manifest later only if multiple runtime files require controlled synchronisation into consumer projects.

Generated files

Generated project-local files must not be committed unless they are deliberately licensed examples.

Examples include:

• Audio catalogues.
• Audio-analysis caches.
• Resolved asset manifests.
• Production specifications containing local paths.
• Files copied into public/vs-assets/.
• Render outputs.
• Temporary frames and contact sheets.

Naming

Use lowercase, hyphen-separated filenames and directory names unless an ecosystem convention requires another format.

Committed files must not contain:

• Personal absolute paths.
• Machine-specific identifiers.
• Usernames.
• Private source locations.
• Secrets or provider credentials.

5. Audio-library protection

A user's personal or licensed audio library is an external source, not part of the VisualSkills repository.

All configured audio sources are read-only.

Prohibited operations

Never:

• Move an original audio file.
• Rename an original audio file.
• Reorganise an original audio library.
• Delete an original audio file.
• Overwrite an original audio file.
• Modify an original audio file in place.
• Rewrite metadata inside an original audio file.
• Commit or push a personal or third-party audio library.
• Hardcode a contributor's personal audio path.
• Delete exact or near duplicates without explicit human approval.

Duplicate handling

Duplicate detection may:

• Calculate hashes.
• Group matching files.
• Record canonical recommendations.
• Report possible storage savings.
• Produce a proposed cleanup manifest for review.

Duplicate detection must not:

• Delete files.
• Replace files.
• Rewrite files.
• Move files.
• Create a destructive mode in v1.

Any future cleanup operation requires a separately reviewed deletion manifest and explicit human approval.

Repository sample assets

The public repository must not ship third-party copyrighted audio.

Audio committed under examples/sample-audio/ must be:

• Original work with documented permission, or
• Clearly licensed for redistribution and the intended sample use, such as CC0.

Every sample asset must have a corresponding licence and provenance record.

Catalogue safety

Catalogue scripts may read configured source libraries and write only to configured generated locations.

They must never write into source audio directories.

A catalogue entry may reference a source file by path, but the public repository must not commit a catalogue containing private absolute paths.

6. Catalogue concepts and licensing

Catalogue records must keep the following four concepts separate:

1. Classification
2. Selection status
3. Rights status
4. Permitted uses

These fields answer different questions and must never be collapsed into one status.

Classification

Classification describes what an asset is.

It includes:

• Asset kind, such as music or SFX.
• Primary category.
• Subcategory.
• Descriptive tags.
• Mood.
• Intensity.
• Instrumentation.
• Production use or sonic role.

Classification does not imply quality approval, legal clearance or usage permission.

Example:

{
  "classification": {
    "kind": "sfx",
    "category": "01-whooshes-swishes",
    "subcategory": "soft-airy",
    "tags": ["light", "transition", "airy"]
  }
}

Selection status

selectionStatus describes whether an asset is eligible for the selection workflow.

Allowed values are:

• approved: passed the relevant technical, editorial and catalogue review.
• candidate: categorised or technically usable but not fully approved.
• review: requires human review before selection.
• blocked: excluded from selection.

Selection status does not establish copyright ownership, licensing or permitted use.

In particular:

selectionStatus: candidate

means only that the asset is a possible catalogue candidate. It is not a licensing status and must never be presented as one.

Rights status

rightsStatus describes the state of rights verification.

Allowed values are:

• verified: traceable evidence supports the recorded permissions.
• review: rights evidence exists or may exist but has not been fully confirmed.
• restricted: known rights or licence terms prohibit or limit relevant use.
• unknown: sufficient rights information is unavailable.

Rights status must be derived from traceable evidence, not filenames, folder names, catalogue classification or selection status.

Permitted uses

permittedUses explicitly records the uses allowed by the verified licence, ownership record or documented internal permission.

It must support specific permissions rather than a single vague commercial flag.

Development and testing permissions

• internal-testing: the asset may be used in local development, automated tests, fixtures and internal QA runs that are never distributed outside the development environment.
• development-preview: the asset may be used in a clearly marked non-public preview render shared only with the project team or the asset's own rights holder for review purposes.

These two permissions exist so that a development render can be audited honestly rather than silently bypassing the rights model.

Distribution and commercial permissions

• personal
• editorial
• organic-social
• commercial-content
• commercial-advertising
• paid-social-advertising
• broadcast-advertising
• client-work
• redistribution
• modification
• synchronisation

The exact vocabulary will be defined in the catalogue schema and config/audio-policy.json.

Development permissions do not imply commercial rights

internal-testing and development-preview are strictly non-commercial, non-distribution permissions.

Neither value implies, grants or substitutes for:

• commercial-content
• commercial-advertising
• paid-social-advertising
• broadcast-advertising
• client-work
• organic-social
• editorial
• redistribution
• synchronisation
• modification

An asset permitted only for internal-testing or development-preview must never appear in a public, client-facing, paid or otherwise distributed deliverable.

Every commercial or distribution permission must be recorded explicitly and independently, supported by its own traceable evidence.

Any render that uses an asset limited to development permissions must be marked as non-cleared and excluded from final delivery.

Absence of permission

An empty permittedUses array means no use has been verified. It does not mean unrestricted use, and it does not imply development permission.

Independent eligibility gates

An asset is eligible for a production only when it passes all applicable gates independently:

1. Its classification matches the production need.
2. Its selectionStatus is allowed by the current workflow.
3. Its rightsStatus satisfies the delivery policy.
4. Its permittedUses explicitly include the intended use, including the intended development use where applicable.
5. Any attribution, territory, term, platform or client restrictions are satisfied.

A positive result from one gate must never override a failure in another.

Development overrides

A development override may allow:

selectionStatus: candidate

for local testing when the output is clearly marked as non-cleared and the asset's permittedUses include internal-testing or development-preview for that context.

A development override must never:

• Change rightsStatus.
• Treat rightsStatus: unknown as verified.
• Bypass rightsStatus: restricted.
• Bypass rightsStatus: review for a use requiring verification.
• Add a permission absent from permittedUses.
• Infer internal-testing or development-preview from an empty permittedUses array.
• Treat internal-testing or development-preview as evidence of commercial rights.
• Permit commercial advertising when commercial-advertising or the appropriate more specific use is not explicitly recorded.
• Make a development render commercially deployable.

If an asset lacks verified rights for the requested use, use a clearly licensed sample asset, request a replacement or stop the affected production step.

Presence does not prove permission

The existence of an asset in a library is not evidence that it may be used commercially.

Every catalogue entry must record enough information to distinguish:

• What the asset is.
• Whether it is approved for workflow selection.
• Where the asset came from.
• Whether its provenance is known.
• Whether its rights have been verified.
• Which uses are explicitly permitted.
• Whether attribution or other conditions apply.

Music rights

Music defaults to:

selectionStatus: candidate
rightsStatus: review
permittedUses: []

It remains under review until commercial advertising rights are explicitly verified and recorded.

A music asset may become technically or editorially approved while its rights remain under review. Such an asset is still ineligible for commercial advertising.

Restricted material

Classifications marked restricted or review in config/audio-policy.json are excluded from automatic selection.

Recognisable third-party intellectual property, unknown licences, weapons, memes and other high-risk material require explicit review and must never be selected merely because a filename matches a production query.

Asset provenance

Where known, catalogue entries should record:

• Source ID.
• Source-relative path.
• Original filename.
• File hash.
• Creator or artist.
• Source website or collection.
• Licence name.
• Licence evidence.
• Attribution text.
• Permitted uses.
• Restrictions.
• Territory.
• Licence term or expiry.
• Client or account limitations.
• Date reviewed.
• Reviewer.
• Rights status.
• Selection status.

Unknown values must remain unknown. Do not infer permission from filenames, source folder names or marketing language such as “copyright free.”

7. Advertising claims and supporting evidence

VisualSkills must distinguish between a user-provided assertion and an independently verified claim.

User-provided assertion

A user-provided assertion is information supplied in a brief, message, document or product description.

It records what the user wants to say, but it is not automatically verified.

Example:

Assertion: "Our platform saves teams 10 hours per week."
Source type: user-provided brief
Verification status: unverified

Independently verified claim

An independently verified claim has traceable supporting evidence that has been examined and found to support the wording used in the production.

Supporting evidence may include:

• Product documentation.
• Reproducible product behaviour.
• A published pricing page.
• A dated internal study with methodology.
• A customer statement with permission and attribution.
• A recognised certification record.
• A reliable third-party source.
• Approved legal or compliance documentation.

Example:

Claim: "Exports are available in CSV and PDF."
Evidence: product documentation URL and verified product interface
Verification status: verified

Claim requirements

Every factual advertising claim must have:

• The exact proposed wording.
• A traceable evidence reference.
• The evidence source type.
• Verification status.
• Any qualification required for accurate presentation.
• An owner or reviewer where formal approval is needed.

Copying a statement from the brief does not satisfy the evidence requirement.

The production workflow must not silently upgrade a user assertion to a verified claim.

Permitted handling of unverified assertions

An unverified assertion may be:

• Removed.
• Rewritten as non-factual brand language when honest and appropriate.
• Presented as a clearly attributed opinion or quotation when permission exists.
• Flagged for evidence before production continues.
• Retained in a draft only when visibly marked as unverified and excluded from final rendering.

Prohibited claims

Never invent or imply:

• Product features.
• Performance results.
• Time or cost savings.
• Revenue impact.
• Customer counts.
• Testimonials.
• Prices or offers.
• Certifications.
• Awards.
• Scarcity.
• Health benefits.
• Sustainability benefits.
• Comparative superiority.

Preserve user-provided product, logo and brand appearance. Never substitute a generated lookalike for a supplied product asset.

8. Delivery profiles and audio analysis

Configurable delivery targets

Loudness and true-peak targets are defined in:

config/delivery-profiles.json

Do not hardcode one loudness standard as universally correct.

Each delivery profile may define:

• Target integrated loudness.
• Allowed loudness tolerance.
• Maximum true peak.
• Measurement method.
• Channel expectations.
• Duration tolerance.
• Frame rate.
• Dimensions.
• Container or codec requirements.

QA must load the selected delivery profile and report actual measurements against it.

Confidence-based analysis

Not every sound has a meaningful BPM, onset or synchronisation anchor.

Analysis values such as the following must support null values and confidence:

• BPM.
• Musical downbeat.
• Onset.
• Peak position.
• Suggested synchronisation anchor.
• Tail duration.
• Loopability.
• Intensity.
• Loudness measurements where input limitations affect reliability.

A suitable representation is:

{
  "value": 120,
  "confidence": 0.82,
  "method": "tempo-analysis"
}

If no reliable result exists:

{
  "value": null,
  "confidence": 0,
  "method": "not-applicable"
}

Low-confidence results must not be treated as precise production instructions.

A resolver may fall back to:

• File start.
• A manually supplied anchor.
• Peak position.
• A review flag.

The selected fallback and its reason must be recorded.

Do not assign BPM to non-musical SFX merely because an analyser emits a number.

9. Portability

VisualSkills targets Linux, macOS and Windows wherever practical.

Paths

All paths come from:

1. Environment variables.
2. visualskills.config.json in the consumer project.
3. Portable defaults relative to the consumer project.

Never commit a personal absolute path.

Use platform path APIs rather than constructing paths with hardcoded separators.

Audio sources

Users may connect zero, one or multiple audio libraries.

VisualSkills must work without any external library by using its clearly licensed sample assets.

A personal audio library is optional and must never become a dependency of the public project.

Implementation environment

Node is the default environment for:

• Setup.
• Configuration loading.
• Path handling.
• Schema validation.
• Catalogue orchestration.
• Search and resolution.
• General QA automation.
• Cross-platform commands.

Python is permitted for focused audio or media analysis only when justified under Section 4.

Shell scripts may be provided as convenience wrappers for Linux and macOS, but core setup and required project operations must not depend exclusively on Bash.

Generated locations

Catalogues, resolved assets, analysis caches and production data are written into the consumer project using configurable relative paths.

They are not written into the VisualSkills installation unless the user explicitly runs a repository-maintenance task.

Sample project

The sample project under examples/sample-saas-ad/ must run from a clean clone using only committed, clearly licensed sample assets.

It must not require:

• A contributor's home directory.
• A private audio library.
• Provider credentials.
• Live AI generation.
• Network access during rendering.

Dependencies

Document all required dependencies and minimum versions in README.md.

Do not introduce a new dependency without identifying:

• What capability requires it.
• Why an existing dependency is insufficient.
• Its licence.
• Its supported platforms.
• How it is installed.
• How compatibility is tested.

10. Coding and testing standards

Determinism

Identical inputs, configuration, catalogues and seeds must produce identical resolved outputs.

Production selection must not use:

• Wall-clock time.
• Unseeded randomness.
• Filesystem enumeration order.
• Unstable object ordering.
• Live search results.

No render-time asset resolution

Do not search for, generate or choose assets during a Remotion render.

Every asset must be resolved before rendering and copied or otherwise made available through the consumer project's supported local asset path.

Validation

Profiles, configuration, catalogue records and production specifications must validate before use.

Validation failures block the pipeline. Do not silently repair invalid inputs in ways that change their meaning.

Source-integrity tests

Audio catalogue and analysis tests must verify that source assets remain unchanged.

At minimum, test:

• File count before and after.
• File hashes before and after for the fixture set.
• No source path was renamed.
• No source file was deleted.
• No source file timestamp or contents were modified by the script where the platform permits reliable checks.

Asset-eligibility tests

Tests must prove that:

• selectionStatus: blocked assets are never returned.
• selectionStatus: review assets are never returned automatically.
• selectionStatus: candidate assets require an explicit development override.
• A candidate override does not alter or bypass rights requirements.
• rightsStatus: unknown assets are never treated as verified.
• rightsStatus: restricted assets are rejected when the requested use conflicts with the restriction.
• rightsStatus: review assets are rejected for commercial advertising until verification is complete.
• Commercial advertising selection requires the appropriate explicit value in permittedUses.
• An empty permittedUses array grants no permission, including no development permission.
• internal-testing and development-preview never satisfy a commercial, client or distribution use request.
• A render containing a development-only asset is marked non-cleared and blocked from final delivery.
• Music without verified commercial advertising rights is not treated as commercially approved.
• Forbidden classifications, categories and tags are respected.
• Classification never changes selection or rights status implicitly.

Script requirements

Every deterministic script must have:

• A clear command-line interface.
• Help output.
• Explicit input and output paths.
• Non-zero exit status on failure.
• Stable output ordering.
• Tests or documented fixtures.
• Dry-run behaviour when it could otherwise overwrite generated data.
• No destructive source-asset operation.

Incremental development

Work in small, reviewable milestones.

Do not generate the entire architecture at once.

Each proposed file must include:

• Its exact repository-relative path.
• Its purpose.
• Complete production-quality contents.
• Validation instructions.
• Any assumptions.
• A pause for approval before proceeding.

No placeholders

Merged files must not contain incomplete placeholders, speculative stubs or empty abstractions.

An intentionally empty runtime/ directory is acceptable because no runtime capability has yet been justified. Creating unused runtime files to make the structure appear complete is not acceptable.

11. AI agent workflow

An AI agent contributing to this repository must:

1. Read this AGENTS.md fully.
2. Inspect the actual repository before proposing changes.
3. Inspect the installed official Remotion skills before implementing Remotion-related behaviour.
4. Use .agents/skills/visualskills/SKILL.md as the production entry point once that skill exists.
5. Delegate technical Remotion implementation to the official Remotion skills.
6. Verify current filesystem inventories rather than relying on historical counts.
7. Treat configured audio libraries as read-only.
8. Write generated catalogues and outputs only to configured generated locations.
9. Keep classification, selection status, rights status and permitted uses separate.
10. Never interpret selectionStatus: candidate as legal clearance.
11. Never interpret internal-testing or development-preview as commercial clearance.
12. Never allow a development override to bypass unknown, unverified or restrictive rights.
13. Prefer a profile, prompt or deterministic script over a new skill.
14. Prefer an existing Remotion capability over VisualSkills runtime code.
15. Preserve the difference between user-provided assertions and independently verified claims.
16. Ask for evidence when a factual advertising claim lacks traceable support.
17. Work one approved milestone at a time.
18. Never assume direct write access to a contributor's machine.
19. Never publish or distribute a completed video on the user's behalf.

12. Anti-complexity rules

Do not add:

• A second VisualSkills skill without explicit justification and approval.
• A dashboard.
• A database.
• A plugin marketplace.
• A speculative provider abstraction.
• A generic scene library before repeated real-project evidence exists.
• A generic animation, transition, caption, rendering or audio-playback layer.
• A runtime helper without a demonstrated Remotion gap.
• A runtime manifest while runtime contains no approved files.
• Duplicate Node and Python implementations without a concrete compatibility need.
• A dependency merely for convenience when an existing project tool is sufficient.
• A combined status field that conflates classification, selection eligibility, rights verification or permitted use.

Prefer the smallest implementation that completes the current milestone reliably.

Every committed file must serve a current, documented purpose.

13. First deliverable

The development test for VisualSkills is one complete 30-second SaaS commercial, rendered in:

• 9:16.
• 16:9.

**Video duration is not limited to the first milestone**

The 30-second SaaS commercial is the first validation milestone, not a hardcoded duration limit or maximum duration for VisualSkills.

VisualSkills must support user-requested video durations, including short-form advertisements, 30-second commercials, 45–60 second ads, 90-second commercials, multi-minute promotional videos and longer projects.

The production workflow must adapt storytelling, narrative structure, scene count, pacing, shot planning, music, sound effects, transitions and delivery QA to the requested duration.

Never assume every project is 30 seconds. Never silently shorten a requested video or impose an arbitrary maximum duration. If a genuine technical limitation affects the requested duration, explain it and obtain approval for an alternative.

The first commercial must:

• Use real or explicitly designated placeholder product UI.
• Use captions, music and SFX.
• Use no generated text-to-speech in v1.
• Resolve audio through the catalogue rather than directory browsing.
• Record the classification, selection status, rights status, permitted uses and provenance of every selected asset.
• Use only audio whose explicitly recorded permittedUses cover the intended context, which for this development test means at least internal-testing or development-preview.
• Treat the resulting render as a non-cleared development artefact unless every selected asset also carries the explicit commercial permission required for distribution.
• Never use a development candidate override to bypass missing, unverified or restrictive rights.
• Never treat internal-testing or development-preview as evidence of commercial advertising rights.
• Distinguish unverified user assertions from evidence-supported claims.
• Use only claims with traceable supporting evidence in the final render.
• Pass the selected configurable delivery profile.
• Pass visual, audio, synchronisation, rights and claim QA.

Nothing expands to additional industries, providers or speculative runtime features until this deliverable passes QA.

14. Schema versioning policy

Schema versions are per-contract, not global. There is no repository-wide version number to synchronise.

• New VisualSkills contracts default to schemaVersion `1.0`.
• Editing content without changing the schema contract (field set, types, semantics, or validation rules) does not increment schemaVersion.
• Increment a contract's version only when its actual contract changes (fields added/removed/renamed, types or semantics changed, validation tightened/loosened in a way consumers must handle differently), and record the reason for the increment in the change/commit description and, where the document carries explanatory notes, in the document itself.
• Never increment a version merely because a file was edited, and never synchronise one contract's version to match an unrelated contract.
• Existing legitimate versions are preserved. In particular `config/audio-policy.json` remains at `1.9` (its current enforced version), while all other contracts default to `1.0`. A version must never be downgraded or normalised to `1.0` without a demonstrated reason and a migration plan.
• Each versioned artefact must declare its version, and its validators/consumers must check the declared version against the supported set defined by the authoritative module for that contract, rejecting unsupported, missing, or malformed versions rather than silently accepting them. Prefer reusing the existing authoritative version constant for a contract over defining a duplicate.
• Agents (including Claude and any other AI coding agent) must not arbitrarily increment schemaVersion when creating or editing files. When in doubt, keep the existing version and record the change reason instead.
