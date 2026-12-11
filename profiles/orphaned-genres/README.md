# Orphaned Genre Profiles (Phase 4.1)

These 16 genre-shaped profile files were discovered during the Phases 0–4
integration audit. They are **not** part of the authoritative 35-genre
taxonomy in `docs/ARCHITECTURE.md` §3 / `scripts/genre/registry.mjs`
(`GENRE_TAXONOMY`), use categories or IDs outside that taxonomy (including a
`documentary` category that the taxonomy does not define), and fail
`validateGenreProfile` cross-validation.

**Decision (Phase 4.1):** relocate out of the active profile directory
(`profiles/video-types/<category>/`) into this quarantine directory rather
than silently admitting them. Admitting new genres or a new category is a
taxonomy decision for the architecture owner (Phase 8 scope), not a
remediation side effect. The genre loader rejects these IDs
(`GENRE_NOT_FOUND` / `GENRE_INVALID_ID`); `genre list`/`genre validate`
never see them.

Files preserved verbatim for a future taxonomy decision:

- `corporate/`: corporate-brand-film, internal-comms, investor-pitch,
  real-estate-property-tour, recruitment-employer-brand
- `documentary/`: behind-the-scenes, bio-profile, historical-retrospective,
  investigative-journalism, mini-doc-case-study
- `education/`: academic-lecture, certification-prep, course-lesson,
  software-tutorial
- `social/`: live-highlights-clips, reaction-commentary

Legacy video-type profiles are unaffected: `profiles/video-types/saas-commercial.json`
(profileType/id shape, validated by `tests/profiles/profile-contracts.test.mjs`)
remains in place.
