import test from "node:test";
import assert from "node:assert/strict";

import {
  PALETTE_SCHEMA_VERSION,
  VisualSkillsPaletteError,
  loadPalettes
} from "../../scripts/audio/palette.mjs";

async function getValidPaletteDocument() {
  const { readFile } = await import("fs/promises");
  const raw = await readFile("./audio/palettes.json", "utf8");
  return JSON.parse(raw);
}

function makeMinimalValidDocument(overrides = {}) {
  return {
    schemaVersion: "1.0",
    purpose: "Test purpose",
    usageRules: ["Rule 1"],
    vocabularies: {
      energyLevelValues: ["low", "medium", "high"],
      cutRhythmValues: ["slow", "moderate", "fast"],
      sfxDensityValues: ["none", "sparse", "moderate", "dense"],
      silenceUseValues: ["rare", "occasional", "frequent", "structural"],
      tempoFeelValues: ["slow", "moderate", "fast", "variable"],
      musicRoleValues: ["foundation", "background-bed", "featured", "sparse-or-none"],
      roleUsageValues: ["primary", "supporting", "optional", "avoid"],
      soundRoles: {
        "opening-impact": "Test",
        "transition": "Test",
        "rhythmic-accent": "Test",
        "interface": "Test",
        "riser": "Test",
        "hit": "Test",
        "ambience": "Test",
        "closing-resolution": "Test"
      },
      musicRoles: {
        "foundation": "Test",
        "background-bed": "Test",
        "featured": "Test",
        "sparse-or-none": "Test"
      }
    },
    palettes: [
      {
        id: "test-palette",
        name: "Test Palette",
        description: "A test palette",
        moodTags: ["test"],
        energyLevel: "medium",
        energyCurve: "Test curve",
        pacing: {
          cutRhythm: "moderate",
          sfxDensity: "sparse",
          silenceUse: "occasional",
          guidance: "Test guidance"
        },
        music: {
          role: "background-bed",
          tempoFeel: "moderate",
          tempoRangeBpm: { min: 90, max: 120 },
          instrumentation: ["piano"],
          texture: ["warm"],
          structureGuidance: "Test structure",
          avoid: ["test"]
        },
        sfx: {
          character: ["clean"],
          roleGuidance: {
            "opening-impact": { usage: "optional", guidance: "Test" },
            "transition": { usage: "optional", guidance: "Test" },
            "rhythmic-accent": { usage: "avoid", guidance: "Test" },
            "interface": { usage: "optional", guidance: "Test" },
            "riser": { usage: "avoid", guidance: "Test" },
            "hit": { usage: "optional", guidance: "Test" },
            "ambience": { usage: "optional", guidance: "Test" },
            "closing-resolution": { usage: "primary", guidance: "Test" }
          },
          avoid: ["test"]
        },
        mixGuidance: "Test mix",
        suitableContexts: ["test"],
        unsuitableContexts: ["test"]
      }
    ],
    ...overrides
  };
}

test("loadPalettes: PALETTE_SCHEMA_VERSION is 1.0", () => {
  assert.equal(PALETTE_SCHEMA_VERSION, "1.0");
});

test("loadPalettes: loads valid palettes.json", async () => {
  const doc = await getValidPaletteDocument();
  const loaded = loadPalettes(doc);
  assert.ok(loaded);
  assert.ok(typeof loaded.getPalette === "function");
  assert.ok(loaded.paletteIds instanceof Array);
  assert.ok(loaded.paletteIds.length >= 10);
});

test("loadPalettes: returns defensive copy (modifying result doesn't affect internal)", async () => {
  const doc = await getValidPaletteDocument();
  const loaded = loadPalettes(doc);
  const firstId = loaded.paletteIds[0];
  const palette = loaded.getPalette(firstId);
  const originalDescription = palette.description;
  palette.description = "MUTATED";
  const fresh = loaded.getPalette(firstId);
  assert.equal(fresh.description, originalDescription);
});

test("loadPalettes: non-object throws PALETTE_DOCUMENT_INVALID", () => {
  assert.throws(
    () => loadPalettes("not an object"),
    (err) => err instanceof VisualSkillsPaletteError && err.code === "PALETTE_DOCUMENT_INVALID"
  );
  assert.throws(
    () => loadPalettes(null),
    (err) => err instanceof VisualSkillsPaletteError && err.code === "PALETTE_DOCUMENT_INVALID"
  );
  assert.throws(
    () => loadPalettes(123),
    (err) => err instanceof VisualSkillsPaletteError && err.code === "PALETTE_DOCUMENT_INVALID"
  );
});

test("loadPalettes: unsupported schemaVersion throws PALETTE_SCHEMA_UNSUPPORTED", () => {
  const doc = makeMinimalValidDocument({ schemaVersion: "2.0" });
  assert.throws(
    () => loadPalettes(doc),
    (err) => err instanceof VisualSkillsPaletteError && err.code === "PALETTE_SCHEMA_UNSUPPORTED"
  );
});

test("loadPalettes: missing purpose throws PALETTE_DOCUMENT_INVALID", () => {
  const doc = makeMinimalValidDocument();
  delete doc.purpose;
  assert.throws(
    () => loadPalettes(doc),
    (err) => err instanceof VisualSkillsPaletteError && err.code === "PALETTE_DOCUMENT_INVALID"
  );
});

test("loadPalettes: missing usageRules throws PALETTE_DOCUMENT_INVALID", () => {
  const doc = makeMinimalValidDocument();
  delete doc.usageRules;
  assert.throws(
    () => loadPalettes(doc),
    (err) => err instanceof VisualSkillsPaletteError && err.code === "PALETTE_DOCUMENT_INVALID"
  );
});

test("loadPalettes: usageRules not array throws PALETTE_DOCUMENT_INVALID", () => {
  const doc = makeMinimalValidDocument({ usageRules: "not array" });
  assert.throws(
    () => loadPalettes(doc),
    (err) => err instanceof VisualSkillsPaletteError && err.code === "PALETTE_DOCUMENT_INVALID"
  );
});

test("loadPalettes: missing vocabularies throws PALETTE_DOCUMENT_INVALID", () => {
  const doc = makeMinimalValidDocument();
  delete doc.vocabularies;
  assert.throws(
    () => loadPalettes(doc),
    (err) => err instanceof VisualSkillsPaletteError && err.code === "PALETTE_DOCUMENT_INVALID"
  );
});

test("loadPalettes: missing palettes array throws PALETTE_DOCUMENT_INVALID", () => {
  const doc = makeMinimalValidDocument();
  delete doc.palettes;
  assert.throws(
    () => loadPalettes(doc),
    (err) => err instanceof VisualSkillsPaletteError && err.code === "PALETTE_DOCUMENT_INVALID"
  );
});

test("loadPalettes: palettes not array throws PALETTE_DOCUMENT_INVALID", () => {
  const doc = makeMinimalValidDocument({ palettes: "not array" });
  assert.throws(
    () => loadPalettes(doc),
    (err) => err instanceof VisualSkillsPaletteError && err.code === "PALETTE_DOCUMENT_INVALID"
  );
});

test("loadPalettes: empty palettes array throws PALETTE_DOCUMENT_INVALID", () => {
  const doc = makeMinimalValidDocument({ palettes: [] });
  assert.throws(
    () => loadPalettes(doc),
    (err) => err instanceof VisualSkillsPaletteError && err.code === "PALETTE_DOCUMENT_INVALID"
  );
});

test("loadPalettes: palette not object throws PALETTE_DOCUMENT_INVALID", () => {
  const doc = makeMinimalValidDocument({ palettes: ["not an object"] });
  assert.throws(
    () => loadPalettes(doc),
    (err) => err instanceof VisualSkillsPaletteError && err.code === "PALETTE_DOCUMENT_INVALID"
  );
});

test("loadPalettes: palette missing id throws PALETTE_DOCUMENT_INVALID", () => {
  const doc = makeMinimalValidDocument({
    palettes: [{ ...makeMinimalValidDocument().palettes[0], id: undefined }]
  });
  assert.throws(
    () => loadPalettes(doc),
    (err) => err instanceof VisualSkillsPaletteError && err.code === "PALETTE_DOCUMENT_INVALID"
  );
});

test("loadPalettes: palette empty id throws PALETTE_DOCUMENT_INVALID", () => {
  const doc = makeMinimalValidDocument({
    palettes: [{ ...makeMinimalValidDocument().palettes[0], id: "" }]
  });
  assert.throws(
    () => loadPalettes(doc),
    (err) => err instanceof VisualSkillsPaletteError && err.code === "PALETTE_DOCUMENT_INVALID"
  );
});

test("loadPalettes: palette missing name throws PALETTE_DOCUMENT_INVALID", () => {
  const doc = makeMinimalValidDocument({
    palettes: [{ ...makeMinimalValidDocument().palettes[0], name: undefined }]
  });
  assert.throws(
    () => loadPalettes(doc),
    (err) => err instanceof VisualSkillsPaletteError && err.code === "PALETTE_DOCUMENT_INVALID"
  );
});

test("loadPalettes: palette empty name throws PALETTE_DOCUMENT_INVALID", () => {
  const doc = makeMinimalValidDocument({
    palettes: [{ ...makeMinimalValidDocument().palettes[0], name: "" }]
  });
  assert.throws(
    () => loadPalettes(doc),
    (err) => err instanceof VisualSkillsPaletteError && err.code === "PALETTE_DOCUMENT_INVALID"
  );
});

test("loadPalettes: duplicate palette ids throws PALETTE_DOCUMENT_INVALID", () => {
  const base = makeMinimalValidDocument().palettes[0];
  const doc = makeMinimalValidDocument({
    palettes: [
      { ...base, id: "dup" },
      { ...base, id: "dup" }
    ]
  });
  assert.throws(
    () => loadPalettes(doc),
    (err) => err instanceof VisualSkillsPaletteError && err.code === "PALETTE_DOCUMENT_INVALID"
  );
});

test("loadPalettes: searchPreferences is optional and not validated when present", () => {
  const doc = makeMinimalValidDocument({
    palettes: [{ ...makeMinimalValidDocument().palettes[0], searchPreferences: "not object" }]
  });
  // searchPreferences is optional - no error expected
  const loaded = loadPalettes(doc);
  assert.ok(loaded);
});

test("loadPalettes: missing required palette fields throws PALETTE_DOCUMENT_INVALID", () => {
  const base = makeMinimalValidDocument().palettes[0];
  const requiredFields = [
    "description", "moodTags", "energyLevel", "energyCurve",
    "pacing", "music", "sfx", "mixGuidance",
    "suitableContexts", "unsuitableContexts"
  ];
  for (const field of requiredFields) {
    const doc = makeMinimalValidDocument({
      palettes: [{ ...base, [field]: undefined }]
    });
    assert.throws(
      () => loadPalettes(doc),
      (err) => err instanceof VisualSkillsPaletteError && err.code === "PALETTE_DOCUMENT_INVALID",
      `Field ${field} should be required`
    );
  }
});

test("loadPalettes: invalid energyLevel throws PALETTE_DOCUMENT_INVALID", () => {
  const doc = makeMinimalValidDocument({
    palettes: [{ ...makeMinimalValidDocument().palettes[0], energyLevel: "invalid" }]
  });
  assert.throws(
    () => loadPalettes(doc),
    (err) => err instanceof VisualSkillsPaletteError && err.code === "PALETTE_DOCUMENT_INVALID"
  );
});

test("loadPalettes: invalid music role throws PALETTE_DOCUMENT_INVALID", () => {
  const doc = makeMinimalValidDocument({
    palettes: [{ ...makeMinimalValidDocument().palettes[0], music: { ...makeMinimalValidDocument().palettes[0].music, role: "invalid" } }]
  });
  assert.throws(
    () => loadPalettes(doc),
    (err) => err instanceof VisualSkillsPaletteError && err.code === "PALETTE_DOCUMENT_INVALID"
  );
});

test("loadPalettes: empty sfx roleGuidance is accepted (validation only checks present keys)", () => {
  const base = makeMinimalValidDocument().palettes[0];
  const doc = makeMinimalValidDocument({
    palettes: [{ ...base, sfx: { ...base.sfx, roleGuidance: {} } }]
  });
  // roleGuidance is validated as an object, but missing roles are not required
  // The validation iterates over keys, so empty object passes
  const loaded = loadPalettes(doc);
  assert.ok(loaded);
});

test("getPalette: resolves known palette id", async () => {
  const doc = await getValidPaletteDocument();
  const loaded = loadPalettes(doc);
  const palette = loaded.getPalette("premium-luxury");
  assert.equal(palette.id, "premium-luxury");
  assert.equal(palette.name, "Premium / Luxury");
});

test("getPalette: throws PALETTE_NOT_FOUND for unknown id", async () => {
  const doc = await getValidPaletteDocument();
  const loaded = loadPalettes(doc);
  assert.throws(
    () => loaded.getPalette("nonexistent"),
    (err) => err instanceof VisualSkillsPaletteError && err.code === "PALETTE_NOT_FOUND"
  );
});

test("getPalette: throws PALETTE_ID_INVALID for empty id", async () => {
  const doc = await getValidPaletteDocument();
  const loaded = loadPalettes(doc);
  assert.throws(
    () => loaded.getPalette(""),
    (err) => err instanceof VisualSkillsPaletteError && err.code === "PALETTE_ID_INVALID"
  );
  assert.throws(
    () => loaded.getPalette(null),
    (err) => err instanceof VisualSkillsPaletteError && err.code === "PALETTE_ID_INVALID"
  );
});

test("getPalette: returns fresh copy each call", async () => {
  const doc = await getValidPaletteDocument();
  const loaded = loadPalettes(doc);
  const p1 = loaded.getPalette("premium-luxury");
  const p2 = loaded.getPalette("premium-luxury");
  assert.notStrictEqual(p1, p2);
  p1.description = "MUTATED";
  const p3 = loaded.getPalette("premium-luxury");
  assert.notEqual(p3.description, "MUTATED");
});

test("listPalettes: returns array of summaries", async () => {
  const doc = await getValidPaletteDocument();
  const loaded = loadPalettes(doc);
  const list = loaded.listPalettes();
  assert.ok(Array.isArray(list));
  assert.ok(list.length >= 10);
  for (const item of list) {
    assert.ok(item.id);
    assert.ok(item.name);
    assert.ok(item.description);
    assert.ok(item.moodTags);
    assert.ok(item.energyLevel);
  }
});

test("listPalettes: returns fresh copy", async () => {
  const doc = await getValidPaletteDocument();
  const loaded = loadPalettes(doc);
  const list1 = loaded.listPalettes();
  const list2 = loaded.listPalettes();
  assert.notStrictEqual(list1, list2);
});

test("loaded object has paletteIds array", async () => {
  const doc = await getValidPaletteDocument();
  const loaded = loadPalettes(doc);
  assert.ok(Array.isArray(loaded.paletteIds));
  assert.ok(loaded.paletteIds.length >= 10);
});

test("loaded object has getPalette function", async () => {
  const doc = await getValidPaletteDocument();
  const loaded = loadPalettes(doc);
  assert.ok(typeof loaded.getPalette === "function");
});

test("VisualSkillsPaletteError: has code and message", () => {
  const err = new VisualSkillsPaletteError("TEST_CODE", "Test message");
  assert.equal(err.name, "VisualSkillsPaletteError");
  assert.equal(err.code, "TEST_CODE");
  assert.equal(err.message, "Test message");
  assert.ok(err instanceof Error);
});