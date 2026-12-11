import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { GENRE_TAXONOMY, getGenreProfile, validateGenreProfile, createGenreEnhancer, listGenres } from "../../scripts/genre/registry.mjs";
import { VALID_TECHNIQUES } from "../../scripts/editorial/vocabulary.mjs";
import { assembleEditorialPlan } from "../../scripts/editorial/intelligence.mjs";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const root = join(__dirname, "../..");

async function loadAll() {
  const profiles = [];
  for (const entry of GENRE_TAXONOMY) {
    profiles.push(await getGenreProfile(entry.id));
  }
  return profiles;
}

test("registry: exactly 35 genres, 6 categories, stable unique IDs", async () => {
  assert.equal(GENRE_TAXONOMY.length, 35);
  const ids = GENRE_TAXONOMY.map(g => g.id);
  assert.equal(new Set(ids).size, 35);
  const cats = new Set(GENRE_TAXONOMY.map(g => g.categoryId));
  assert.deepEqual([...cats].sort(), ["commercial", "corporate", "education", "film", "social", "trailer"]);
  for (const g of GENRE_TAXONOMY) {
    // Canonical file exists at the taxonomy path.
    const [cat, name] = g.id.split("/");
    const raw = JSON.parse(await readFile(join(root, "profiles/video-types", cat, `${name}.json`), "utf8"));
    assert.equal(raw.genreId, g.id);
    assert.equal(raw.categoryId, g.categoryId);
    assert.equal(raw.displayName, g.displayName);
  }
});

test("every profile passes full completeness validation (Phase 8 bar)", async () => {
  for (const entry of GENRE_TAXONOMY) {
    const profile = await getGenreProfile(entry.id);
    const v = validateGenreProfile(profile);
    assert.ok(v.valid, `${entry.id}: ${v.errors.join("; ")}`);
  }
});

test("every profile carries substantive creative direction and Remotion guidance", async () => {
  const profiles = await loadAll();
  for (const p of profiles) {
    assert.ok(p.creativeDirection.objectives.length >= 2, `${p.genreId} objectives`);
    assert.ok(p.creativeDirection.audience.length >= 10, `${p.genreId} audience`);
    assert.ok(p.creativeDirection.storytellingApproach.length >= 20, `${p.genreId} storytelling`);
    assert.ok(p.creativeDirection.mistakesToAvoid.length >= 2, `${p.genreId} mistakes`);
    const rg = p.remotionGuidance;
    for (const key of ["compositionStructure", "sequenceOrganization", "timingStrategy", "typography", "transitions", "animation", "audioIntegration", "responsiveLayout", "renderingConsiderations"]) {
      assert.ok(typeof rg[key] === "string" && rg[key].length >= 20, `${p.genreId} remotionGuidance.${key}`);
    }
    assert.ok(Array.isArray(rg.reusableComponents) && rg.reusableComponents.length >= 2, `${p.genreId} reusableComponents`);
  }
});

test("specialization signatures: genre-specific intelligence is genuinely distinct", async () => {
  const byId = {};
  for (const p of await loadAll()) byId[p.genreId] = p;
  const contains = (text, needle) => text.toLowerCase().includes(needle.toLowerCase());
  const blob = (p) => JSON.stringify(p);

  assert.ok(contains(blob(byId["commercial/fashion-lookbook"]), "garment"), "fashion garment movement");
  assert.ok(contains(blob(byId["commercial/fashion-lookbook"]), "fabric"), "fashion fabric detail");
  assert.ok(contains(blob(byId["commercial/vsl"]), "objection"), "vsl objection handling");
  assert.ok(contains(blob(byId["commercial/crowdfunding"]), "prototype"), "crowdfunding prototype");
  assert.ok(contains(blob(byId["commercial/unboxing-review"]), "sealed"), "unboxing reveal chronology");
  assert.ok(contains(blob(byId["trailer/stream-overlay"]), "gameplay"), "stream overlay gameplay-safe zones");
  assert.ok(contains(blob(byId["trailer/logo-reveal"]), "lockup"), "logo reveal lockup hold");
  assert.ok(contains(blob(byId["social/podcast-multicam"]), "speaker"), "podcast active-speaker switching");
  assert.ok(contains(blob(byId["social/gaming-montage"]), "clutch"), "gaming clutch moments");
  assert.ok(contains(blob(byId["corporate/real-estate"]), "floor"), "real-estate floor-plan order");
  assert.ok(contains(blob(byId["corporate/wedding-event"]), "vow"), "wedding vows");
  assert.ok(contains(blob(byId["corporate/digital-signage"]), "viewing distance"), "signage viewing distance");
  assert.ok(contains(blob(byId["corporate/fitness-follow-along"]), "form"), "fitness form visibility");
  assert.ok(contains(blob(byId["education/sop-onboarding"]), "warning"), "sop warnings");
  assert.ok(contains(blob(byId["education/online-course"]), "objective"), "course learning objectives");
  assert.ok(contains(blob(byId["film/music-video"]), "lip-sync"), "music video lip sync");
  assert.ok(contains(blob(byId["film/stand-up-live"]), "punchline"), "stand-up punchline timing");
  assert.ok(contains(blob(byId["film/3d-cgi-vfx"]), "lighting"), "cgi lighting match");
  assert.ok(contains(blob(byId["film/mini-doc-video-essay"]), "citation"), "documentary citations");
  assert.ok(contains(blob(byId["film/short-film"]), "motif"), "short film motifs");
});

test("uniqueness: storytelling and composition guidance are not boilerplate copies", async () => {
  const profiles = await loadAll();
  const stories = profiles.map(p => p.creativeDirection.storytellingApproach);
  assert.equal(new Set(stories).size, 35, "storytellingApproach must be unique per genre");
  const comps = profiles.map(p => p.remotionGuidance.compositionStructure);
  assert.equal(new Set(comps).size, 35, "compositionStructure must be unique per genre");
  const audiences = profiles.map(p => p.creativeDirection.audience);
  assert.equal(new Set(audiences).size, 35);
});

test("technique coverage: all 22 techniques are endorsed and prohibited somewhere in the registry", async () => {
  const profiles = await loadAll();
  for (const tech of VALID_TECHNIQUES) {
    const endorsed = profiles.some(p => ["required", "preferred"].includes(p.techniquePreferences[tech]?.preference));
    const prohibited = profiles.some(p => p.techniquePreferences[tech]?.preference === "avoid");
    assert.ok(endorsed, `${tech} must be required/preferred in at least one genre`);
    assert.ok(prohibited, `${tech} must be avoid in at least one genre (explicit prohibitions)`);
  }
});

test("shot planning + pacing + audio + delivery fields are substantive per profile", async () => {
  for (const p of await loadAll()) {
    assert.ok(p.shotTypes.length >= 5, `${p.genreId} shots`);
    assert.ok(p.shotTypes.filter(s => s.required).length >= 3, `${p.genreId} required shots`);
    assert.ok(p.genreSpecificQA.length >= 5, `${p.genreId} qa`);
    assert.ok(p.maximumSceneSeconds >= p.averageSceneSeconds, `${p.genreId} pacing sanity`);
    assert.ok(p.averageSceneSeconds > 0, `${p.genreId} avg scene`);
    assert.ok(Array.isArray(p.deliveryAspects) && p.deliveryAspects.length >= 1, `${p.genreId} delivery aspects`);
    assert.ok(Object.keys(p.platformOverrides).length >= 2, `${p.genreId} platform overrides`);
    assert.ok(p.silenceWindows.length >= 2, `${p.genreId} silence windows`);
    assert.ok(p.cutDensityRange.minCutsPerMinute <= p.cutDensityRange.maxCutsPerMinute, `${p.genreId} cut density range`);
    const qaIds = p.genreSpecificQA.map(q => q.checkId);
    assert.equal(new Set(qaIds).size, qaIds.length, `${p.genreId} QA checkIds unique`);
    const shotTypes = p.shotTypes.map(s => s.type);
    assert.equal(new Set(shotTypes).size, shotTypes.length, `${p.genreId} shot types unique`);
    for (const s of p.shotTypes) {
      assert.ok(s.durationGuidance && s.durationGuidance.maxFrames >= s.durationGuidance.minFrames,
        `${p.genreId}/${s.type} duration guidance sane`);
    }
  }
});

test("determinism: loading all profiles twice yields identical serialization", async () => {
  const a = await loadAll();
  const b = await loadAll();
  assert.equal(JSON.stringify(a), JSON.stringify(b));
});

test("listGenres: all 35 implemented under completeness-based status", async () => {
  const genres = await listGenres();
  assert.equal(genres.length, 35);
  assert.ok(genres.every(g => g.implemented === true), genres.filter(g => !g.implemented).map(g => g.id).join(","));
});

test("editorial integration: a Phase-8 genre drives assembly like Phase-4 genres", async () => {
  const profile = await getGenreProfile("commercial/fashion-lookbook");
  const brief = {
    intakeSchemaVersion: "1.0",
    product: { name: "Seasonal Collection" },
    production: { aspects: ["16:9"], requestedDurationSeconds: 30, durationStated: true, styleHints: [] },
    deliverables: [{ aspect: "16:9" }],
    brandAssets: {},
    rightsContextDraft: { intendedUses: ["commercial-advertising"] },
    constraints: { mandatories: [] }
  };
  const sha = "sha256:" + "a".repeat(64);
  const shot = (i, tags) => ({
    shotId: `s${i}`, sourceAssetId: "src-01", startSeconds: (i - 1) * 3, endSeconds: i * 3,
    cameraMotion: "static", tags, quality: 90, detector: "test", confidence: 0.9
  });
  const mediaIndex = {
    mediaIndexId: "mi-fashion",
    sources: [{ assetId: "src-01", path: "assets/src-01.mp4", sha256: sha, durationSeconds: 36, readable: true, hasAudio: true, rights: { eligible: true } }],
    shots: [
      shot(1, ["hook", "attention", "opening", "title"]),
      shot(2, ["problem", "context"]),
      shot(3, ["solution", "easy"]),
      shot(4, ["demo", "interface", "product"]),
      shot(5, ["benefits", "result"]),
      shot(6, ["social-proof", "customer"]),
      shot(7, ["cta", "button", "click"]),
      shot(8, ["brand-close", "logo", "brand"])
    ]
  };
  const audioAnalysis = {
    analysisId: "an-fashion",
    source: { assetId: "src-01", sha256: sha },
    payload: {
      beats: Array.from({ length: 20 }, (_, i) => ({ t: i + 0.5, confidence: 0.9 })),
      downbeats: Array.from({ length: 6 }, (_, i) => ({ t: i * 5, confidence: 0.9 })),
      sections: [{ id: "section-0", start: 0, end: 36 }],
      onsets: [{ t: 1, strength: 0.8, confidence: 0.8 }]
    }
  };
  const plan = await assembleEditorialPlan(
    { brief, claims: { claims: [] }, mediaIndex, audioAnalysis, transcript: null },
    { seed: "p8", projectId: "p8", frameRate: 30, durationSeconds: 30, genreId: "commercial/fashion-lookbook", genreProfile: profile }
  );
  assert.equal(plan.projectReference.genreProfileId, "commercial/fashion-lookbook");
  assert.ok(plan.genreApplication.structureId);
  assert.ok(plan.shots.length > 0);
  assert.ok(plan.genreApplication.techniquesUsed.length >= 1);
});

test("enhancer: Phase-8 genre produces duration-fitted structure selection", async () => {
  const enhancer = await createGenreEnhancer("film/music-video");
  const selected = enhancer.selectNarrativeStructure(180, 30);
  assert.ok(selected.structureId);
  assert.ok(selected.beats.length >= 3);
  for (const beat of selected.beats) {
    assert.ok(beat.targetSeconds > 0, `${beat.id} scaled seconds`);
  }
});
