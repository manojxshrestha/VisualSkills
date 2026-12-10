import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "fs/promises";
import { join } from "path";
import { fileURLToPath } from "url";

const __dirname = fileURLToPath(new URL(".", import.meta.url));

const SCHEMA_PATH = join(__dirname, "../../profiles/profile.schema.json");
const STYLES_PATH = join(__dirname, "../../profiles/styles.json");
const ASPECTS_PATH = join(__dirname, "../../profiles/aspects.json");
const VIDEO_TYPES_DIR = join(__dirname, "../../profiles/video-types");
const INDUSTRIES_DIR = join(__dirname, "../../profiles/industries");

let schema;

async function loadSchema() {
  if (!schema) {
    const raw = await readFile(SCHEMA_PATH, "utf8");
    schema = JSON.parse(raw);
  }
  return schema;
}

function validateAgainstSchema(data, schemaRef) {
  const errors = [];
  function check(obj, sch, path = "") {
    if (sch.type === "object" && sch.properties) {
      if (typeof obj !== "object" || obj === null) {
        errors.push(`${path}: expected object`);
        return;
      }
      if (sch.required) {
        for (const req of sch.required) {
          if (!(req in obj)) {
            errors.push(`${path}.${req}: required property missing`);
          }
        }
      }
      if (sch.additionalProperties === false) {
        for (const key of Object.keys(obj)) {
          if (!sch.properties[key] && !sch.patternProperties) {
            errors.push(`${path}.${key}: additional property not allowed`);
          }
        }
      }
      for (const [key, propSchema] of Object.entries(sch.properties)) {
        if (key in obj) {
          check(obj[key], propSchema, `${path}.${key}`);
        }
      }
      if (sch.patternProperties) {
        for (const [key, value] of Object.entries(obj)) {
          let matched = false;
          for (const [pattern, patternSchema] of Object.entries(sch.patternProperties)) {
            if (new RegExp(pattern).test(key)) {
              check(value, patternSchema, `${path}.${key}`);
              matched = true;
              break;
            }
          }
          if (!matched && !sch.properties[key]) {
            errors.push(`${path}.${key}: no matching pattern property`);
          }
        }
      }
    } else if (sch.type === "array") {
      if (!Array.isArray(obj)) {
        errors.push(`${path}: expected array`);
        return;
      }
      if (sch.minItems && obj.length < sch.minItems) {
        errors.push(`${path}: array must have at least ${sch.minItems} items`);
      }
      if (sch.uniqueItems) {
        const seen = new Set();
        for (const item of obj) {
          const str = JSON.stringify(item);
          if (seen.has(str)) {
            errors.push(`${path}: duplicate array item`);
          }
          seen.add(str);
        }
      }
      if (sch.items) {
        for (let i = 0; i < obj.length; i++) {
          check(obj[i], sch.items, `${path}[${i}]`);
        }
      }
    } else if (sch.type === "string") {
      if (typeof obj !== "string") {
        errors.push(`${path}: expected string`);
        return;
      }
      if (sch.minLength && obj.length < sch.minLength) {
        errors.push(`${path}: string too short (min ${sch.minLength})`);
      }
      if (sch.maxLength && obj.length > sch.maxLength) {
        errors.push(`${path}: string too long (max ${sch.maxLength})`);
      }
      if (sch.pattern && !new RegExp(sch.pattern).test(obj)) {
        errors.push(`${path}: string does not match pattern ${sch.pattern}`);
      }
      if (sch.enum && !sch.enum.includes(obj)) {
        errors.push(`${path}: value "${obj}" not in enum [${sch.enum.join(", ")}]`);
      }
      if (sch.const && obj !== sch.const) {
        errors.push(`${path}: must be "${sch.const}"`);
      }
      if (sch.format === "date") {
        if (!/^\d{4}-\d{2}-\d{2}$/.test(obj)) {
          errors.push(`${path}: not a valid ISO date`);
        }
      }
    } else if (sch.type === "integer" || sch.type === "number") {
      if (typeof obj !== "number" || !Number.isFinite(obj)) {
        errors.push(`${path}: expected number`);
        return;
      }
      if (sch.type === "integer" && !Number.isInteger(obj)) {
        errors.push(`${path}: expected integer`);
      }
      if (sch.minimum !== undefined && obj < sch.minimum) {
        errors.push(`${path}: value ${obj} below minimum ${sch.minimum}`);
      }
      if (sch.maximum !== undefined && obj > sch.maximum) {
        errors.push(`${path}: value ${obj} above maximum ${sch.maximum}`);
      }
    } else if (sch.type === "boolean") {
      if (typeof obj !== "boolean") {
        errors.push(`${path}: expected boolean`);
      }
    } else if (sch.enum) {
      if (!sch.enum.includes(obj)) {
        errors.push(`${path}: value "${obj}" not in enum [${sch.enum.join(", ")}]`);
      }
    } else if (sch.anyOf) {
      let matched = false;
      for (const alt of sch.anyOf) {
        const altErrors = [];
        function checkAlt(o, s, p) {
          if (s.type === "object" && s.properties) {
            if (typeof o !== "object" || o === null) return false;
            if (s.required) {
              for (const req of s.required) if (!(req in o)) return false;
            }
            for (const [k, v] of Object.entries(s.properties)) {
              if (k in o && !checkAlt(o[k], v, `${p}.${k}`)) return false;
            }
            return true;
          } else if (s.type === "string") {
            if (typeof o !== "string") return false;
            if (s.enum && !s.enum.includes(o)) return false;
            if (s.pattern && !new RegExp(s.pattern).test(o)) return false;
            return true;
          }
          return true;
        }
        if (checkAlt(obj, alt, path)) {
          matched = true;
          break;
        }
      }
      if (!matched) {
        errors.push(`${path}: does not match any of the allowed alternatives`);
      }
    }
  }
  check(data, schemaRef);
  return errors;
}

async function loadJson(path) {
  const raw = await readFile(path, "utf8");
  return JSON.parse(raw);
}

test("profile.schema.json: loads and is valid JSON Schema", async () => {
  const s = await loadSchema();
  assert.equal(s.$schema, "http://json-schema.org/draft-07/schema#");
  assert.equal(s.title, "VisualSkills Profile Schema");
  assert.ok(s.properties.schemaVersion);
  assert.ok(s.properties.profileType);
  assert.ok(s.properties.id);
  assert.ok(s.required.includes("schemaVersion"));
  assert.ok(s.required.includes("profileType"));
  assert.ok(s.required.includes("id"));
});

test("profile.schema.json: schemaVersion is 1.0", async () => {
  const s = await loadSchema();
  assert.equal(s.properties.schemaVersion.const, "1.0");
});

test("profile.schema.json: profileType enum has industry and video-type", async () => {
  const s = await loadSchema();
  assert.deepEqual(s.properties.profileType.enum.sort(), ["industry", "video-type"]);
});

test("styles.json: loads and has correct structure", async () => {
  const data = await loadJson(STYLES_PATH);
  assert.equal(data.schemaVersion, "1.0");
  assert.ok(Array.isArray(data.styles));
  assert.ok(data.styles.length >= 7);
  for (const style of data.styles) {
    assert.ok(style.id);
    assert.ok(style.name);
    assert.ok(style.description);
    assert.ok(style.visualAttributes);
    assert.ok(style.audioAttributes);
    assert.ok(style.suitableFor);
    assert.ok(style.avoidFor);
    assert.match(style.id, /^[a-z0-9-]+$/);
  }
});

test("styles.json: style IDs are unique", async () => {
  const data = await loadJson(STYLES_PATH);
  const ids = data.styles.map(s => s.id);
  const unique = new Set(ids);
  assert.equal(ids.length, unique.size);
});

test("styles.json: audioAttributes reference valid palette IDs", async () => {
  const data = await loadJson(STYLES_PATH);
  const paletteIds = new Set([
    "premium-luxury", "modern-technology", "corporate-trustworthy",
    "energetic-high-impact", "cinematic-dramatic", "minimal-elegant",
    "playful-upbeat", "documentary-authentic", "calm-wellness", "suspense-tension"
  ]);
  for (const style of data.styles) {
    for (const pid of style.audioAttributes.preferredPalettes) {
      assert.ok(paletteIds.has(pid), `Style ${style.id} references unknown palette: ${pid}`);
    }
    assert.ok(["foundation", "background-bed", "featured", "sparse-or-none"].includes(style.audioAttributes.musicRole));
    assert.ok(["none", "sparse", "moderate", "dense"].includes(style.audioAttributes.sfxDensity));
    assert.ok(["rare", "occasional", "frequent", "structural"].includes(style.audioAttributes.silenceUse));
  }
});

test("aspects.json: loads and has correct structure", async () => {
  const data = await loadJson(ASPECTS_PATH);
  assert.equal(data.schemaVersion, "1.0");
  assert.ok(Array.isArray(data.aspects));
  assert.ok(data.aspects.length >= 6);
  for (const aspect of data.aspects) {
    assert.ok(aspect.id);
    assert.ok(aspect.name);
    assert.ok(aspect.description);
    assert.ok(aspect.ratio);
    assert.ok(Array.isArray(aspect.referenceResolutions));
    assert.ok(aspect.referenceResolutions.length >= 2);
    for (const res of aspect.referenceResolutions) {
      assert.ok(typeof res.width === "number");
      assert.ok(typeof res.height === "number");
      assert.ok(res.label);
    }
    assert.ok(Array.isArray(aspect.commonUseCases));
    assert.ok(aspect.safeZones);
    assert.ok(typeof aspect.safeZones.titleSafePercent === "number");
    assert.ok(typeof aspect.safeZones.actionSafePercent === "number");
  }
});

test("aspects.json: aspect IDs are unique and match ratio format", async () => {
  const data = await loadJson(ASPECTS_PATH);
  const ids = data.aspects.map(a => a.id);
  const unique = new Set(ids);
  assert.equal(ids.length, unique.size);
  for (const aspect of data.aspects) {
    assert.match(aspect.id, /^\d+:\d+$/);
    assert.equal(aspect.id, aspect.ratio);
  }
});

test("saas-commercial.json: loads and validates against schema", async () => {
  const data = await loadJson(join(VIDEO_TYPES_DIR, "saas-commercial.json"));
  const schemaDoc = await loadSchema();
  const errors = validateAgainstSchema(data, schemaDoc);
  if (errors.length > 0) {
    console.error("Validation errors:", errors);
  }
  assert.equal(errors.length, 0, `Schema validation failed: ${errors.join("; ")}`);
  assert.equal(data.profileType, "video-type");
  assert.equal(data.id, "saas-commercial");
});

test("saas-commercial.json: ID matches filename", async () => {
  const data = await loadJson(join(VIDEO_TYPES_DIR, "saas-commercial.json"));
  assert.equal(data.id, "saas-commercial");
});

test("saas-commercial.json: defaults reference valid aspect ratios", async () => {
  const data = await loadJson(join(VIDEO_TYPES_DIR, "saas-commercial.json"));
  const aspectsData = await loadJson(ASPECTS_PATH);
  const validAspects = new Set(aspectsData.aspects.map(a => a.id));
  for (const ar of data.defaults.aspectRatios) {
    assert.ok(validAspects.has(ar), `Invalid aspect ratio: ${ar}`);
  }
  for (const ar of data.constraints.requiredAspectRatios) {
    assert.ok(validAspects.has(ar), `Invalid required aspect ratio: ${ar}`);
    assert.ok(data.defaults.aspectRatios.includes(ar), `Required aspect ${ar} not in defaults`);
  }
});

test("saas-commercial.json: defaults reference valid delivery profile IDs", async () => {
  const data = await loadJson(join(VIDEO_TYPES_DIR, "saas-commercial.json"));
  const deliveryData = await loadJson(join(__dirname, "../../config/delivery-profiles.json"));
  const validDelivery = new Set(deliveryData.profiles.map(p => p.id));
  for (const dp of data.defaults.deliveryProfileIds) {
    assert.ok(validDelivery.has(dp), `Invalid delivery profile ID: ${dp}`);
  }
});

test("saas-commercial.json: defaults reference valid audio palette IDs", async () => {
  const data = await loadJson(join(VIDEO_TYPES_DIR, "saas-commercial.json"));
  const paletteIds = new Set([
    "premium-luxury", "modern-technology", "corporate-trustworthy",
    "energetic-high-impact", "cinematic-dramatic", "minimal-elegant",
    "playful-upbeat", "documentary-authentic", "calm-wellness", "suspense-tension"
  ]);
  for (const pid of data.defaults.audioPaletteIds) {
    assert.ok(paletteIds.has(pid), `Invalid audio palette ID: ${pid}`);
  }
});

test("saas-commercial.json: defaults musicRoles and sfxRoles use valid vocabularies", async () => {
  const data = await loadJson(join(VIDEO_TYPES_DIR, "saas-commercial.json"));
  const validMusicRoles = ["foundation", "background-bed", "featured", "sparse-or-none"];
  const validSfxRoles = ["opening-impact", "transition", "rhythmic-accent", "interface", "riser", "hit", "ambience", "closing-resolution"];
  for (const mr of data.defaults.musicRoles) {
    assert.ok(validMusicRoles.includes(mr), `Invalid music role: ${mr}`);
  }
  for (const sr of data.defaults.sfxRoles) {
    assert.ok(validSfxRoles.includes(sr), `Invalid SFX role: ${sr}`);
  }
});

test("saas-commercial.json: constraints.requiredPermittedUses use valid values from audio-policy", async () => {
  const data = await loadJson(join(VIDEO_TYPES_DIR, "saas-commercial.json"));
  const validPermittedUses = [
    "internal-testing", "development-preview", "personal", "editorial",
    "organic-social", "commercial-content", "commercial-advertising",
    "paid-social-advertising", "broadcast-advertising", "client-work",
    "redistribution", "modification", "synchronisation"
  ];
  for (const pu of data.constraints.requiredPermittedUses) {
    assert.ok(validPermittedUses.includes(pu), `Invalid permitted use: ${pu}`);
  }
});

test("saas-commercial.json: scene sequence purposes use vocabularies.scenePurposeValues", async () => {
  const data = await loadJson(join(VIDEO_TYPES_DIR, "saas-commercial.json"));
  const validPurposes = new Set(data.vocabularies.scenePurposeValues);
  for (const scene of data.structure.recommendedSceneSequence) {
    assert.ok(validPurposes.has(scene.purpose), `Scene purpose not in vocabulary: ${scene.purpose}`);
    assert.ok(scene.minDurationPercent <= scene.maxDurationPercent);
    assert.ok(typeof scene.required === "boolean");
  }
  for (const [key, template] of Object.entries(data.structure.sceneTemplates)) {
    assert.ok(validPurposes.has(template.purpose), `Template purpose not in vocabulary: ${template.purpose}`);
    assert.equal(template.purpose, key);
  }
});

test("saas-commercial.json: shotGuidance uses valid enum values", async () => {
  const data = await loadJson(join(VIDEO_TYPES_DIR, "saas-commercial.json"));
  const sg = data.structure.shotGuidance;
  assert.ok(["screen-capture", "animated-mockup", "live-demo", "abstract-representation", "mixed"].includes(sg.productUiTreatment));
  assert.ok(["minimal-lower-third", "dynamic-kinetic", "caption-sync", "branded-title-cards", "none"].includes(sg.textOverlayStyle));
  assert.ok(["cut", "fade", "slide", "wipe", "match-cut", "morph", "mixed"].includes(sg.transitionStyle));
  assert.ok(["corner-bug", "end-card", "intro-outro", "integrated", "per-scene", "minimal"].includes(sg.brandingPlacement));
});

test("software-saas.json: loads and validates against schema", async () => {
  const data = await loadJson(join(INDUSTRIES_DIR, "software-saas.json"));
  const schemaDoc = await loadSchema();
  const errors = validateAgainstSchema(data, schemaDoc);
  if (errors.length > 0) {
    console.error("Validation errors:", errors);
  }
  assert.equal(errors.length, 0, `Schema validation failed: ${errors.join("; ")}`);
  assert.equal(data.profileType, "industry");
  assert.equal(data.id, "software-saas");
});

test("software-saas.json: ID matches filename", async () => {
  const data = await loadJson(join(INDUSTRIES_DIR, "software-saas.json"));
  assert.equal(data.id, "software-saas");
});

test("software-saas.json: defaults reference valid aspect ratios", async () => {
  const data = await loadJson(join(INDUSTRIES_DIR, "software-saas.json"));
  const aspectsData = await loadJson(ASPECTS_PATH);
  const validAspects = new Set(aspectsData.aspects.map(a => a.id));
  for (const ar of data.defaults.aspectRatios) {
    assert.ok(validAspects.has(ar), `Invalid aspect ratio: ${ar}`);
  }
  for (const ar of data.constraints.requiredAspectRatios) {
    assert.ok(validAspects.has(ar), `Invalid required aspect ratio: ${ar}`);
    assert.ok(data.defaults.aspectRatios.includes(ar), `Required aspect ${ar} not in defaults`);
  }
});

test("software-saas.json: defaults reference valid delivery profile IDs", async () => {
  const data = await loadJson(join(INDUSTRIES_DIR, "software-saas.json"));
  const deliveryData = await loadJson(join(__dirname, "../../config/delivery-profiles.json"));
  const validDelivery = new Set(deliveryData.profiles.map(p => p.id));
  for (const dp of data.defaults.deliveryProfileIds) {
    assert.ok(validDelivery.has(dp), `Invalid delivery profile ID: ${dp}`);
  }
});

test("software-saas.json: defaults reference valid audio palette IDs", async () => {
  const data = await loadJson(join(INDUSTRIES_DIR, "software-saas.json"));
  const paletteIds = new Set([
    "premium-luxury", "modern-technology", "corporate-trustworthy",
    "energetic-high-impact", "cinematic-dramatic", "minimal-elegant",
    "playful-upbeat", "documentary-authentic", "calm-wellness", "suspense-tension"
  ]);
  for (const pid of data.defaults.audioPaletteIds) {
    assert.ok(paletteIds.has(pid), `Invalid audio palette ID: ${pid}`);
  }
});

test("software-saas.json: defaults musicRoles and sfxRoles use valid vocabularies", async () => {
  const data = await loadJson(join(INDUSTRIES_DIR, "software-saas.json"));
  const validMusicRoles = ["foundation", "background-bed", "featured", "sparse-or-none"];
  const validSfxRoles = ["opening-impact", "transition", "rhythmic-accent", "interface", "riser", "hit", "ambience", "closing-resolution"];
  for (const mr of data.defaults.musicRoles) {
    assert.ok(validMusicRoles.includes(mr), `Invalid music role: ${mr}`);
  }
  for (const sr of data.defaults.sfxRoles) {
    assert.ok(validSfxRoles.includes(sr), `Invalid SFX role: ${sr}`);
  }
});

test("software-saas.json: scene sequence purposes use vocabularies.scenePurposeValues", async () => {
  const data = await loadJson(join(INDUSTRIES_DIR, "software-saas.json"));
  const validPurposes = new Set(data.vocabularies.scenePurposeValues);
  for (const scene of data.structure.recommendedSceneSequence) {
    assert.ok(validPurposes.has(scene.purpose), `Scene purpose not in vocabulary: ${scene.purpose}`);
    assert.ok(scene.minDurationPercent <= scene.maxDurationPercent);
    assert.ok(typeof scene.required === "boolean");
  }
  for (const [key, template] of Object.entries(data.structure.sceneTemplates)) {
    assert.ok(validPurposes.has(template.purpose), `Template purpose not in vocabulary: ${template.purpose}`);
    assert.equal(template.purpose, key);
  }
});

test("software-saas.json: shotGuidance uses valid enum values", async () => {
  const data = await loadJson(join(INDUSTRIES_DIR, "software-saas.json"));
  const sg = data.structure.shotGuidance;
  assert.ok(["screen-capture", "animated-mockup", "live-demo", "abstract-representation", "mixed"].includes(sg.productUiTreatment));
  assert.ok(["minimal-lower-third", "dynamic-kinetic", "caption-sync", "branded-title-cards", "none"].includes(sg.textOverlayStyle));
  assert.ok(["cut", "fade", "slide", "wipe", "match-cut", "morph", "mixed"].includes(sg.transitionStyle));
  assert.ok(["corner-bug", "end-card", "intro-outro", "integrated", "per-scene", "minimal"].includes(sg.brandingPlacement));
});

test("all profile files: created/updated dates are valid ISO dates", async () => {
  const files = [
    join(VIDEO_TYPES_DIR, "saas-commercial.json"),
    join(INDUSTRIES_DIR, "software-saas.json")
  ];
  for (const file of files) {
    const data = await loadJson(file);
    assert.match(data.created, /^\d{4}-\d{2}-\d{2}$/);
    assert.match(data.updated, /^\d{4}-\d{2}-\d{2}$/);
    // Updated should not be before created
    assert.ok(data.updated >= data.created);
  }
});

test("all profile files: version follows semver", async () => {
  const files = [
    join(VIDEO_TYPES_DIR, "saas-commercial.json"),
    join(INDUSTRIES_DIR, "software-saas.json")
  ];
  for (const file of files) {
    const data = await loadJson(file);
    assert.match(data.version, /^\d+\.\d+\.\d+$/);
  }
});

test("all profile files: tags are lowercase hyphen-separated", async () => {
  const files = [
    join(VIDEO_TYPES_DIR, "saas-commercial.json"),
    join(INDUSTRIES_DIR, "software-saas.json")
  ];
  for (const file of files) {
    const data = await loadJson(file);
    for (const tag of data.tags) {
      assert.match(tag, /^[a-z0-9-]+$/);
    }
    // Tags unique
    assert.equal(data.tags.length, new Set(data.tags).size);
  }
});

test("schema: required fields cover all profile data sections", async () => {
  const s = await loadSchema();
  const required = s.required;
  assert.ok(required.includes("defaults"));
  assert.ok(required.includes("constraints"));
  assert.ok(required.includes("vocabularies"));
  assert.ok(required.includes("structure"));
  // Check nested required fields
  assert.ok(s.properties.defaults.required.includes("durationSeconds"));
  assert.ok(s.properties.defaults.required.includes("aspectRatios"));
  assert.ok(s.properties.defaults.required.includes("deliveryProfileIds"));
  assert.ok(s.properties.defaults.required.includes("audioPaletteIds"));
  assert.ok(s.properties.defaults.required.includes("musicRoles"));
  assert.ok(s.properties.defaults.required.includes("sfxRoles"));
  assert.ok(s.properties.defaults.required.includes("captionStyle"));
  assert.ok(s.properties.defaults.required.includes("pacing"));
  assert.ok(s.properties.constraints.required.includes("minDurationSeconds"));
  assert.ok(s.properties.constraints.required.includes("maxDurationSeconds"));
  assert.ok(s.properties.constraints.required.includes("requiredAspectRatios"));
  assert.ok(s.properties.constraints.required.includes("forbiddenAudioCategories"));
  assert.ok(s.properties.constraints.required.includes("requiredPermittedUses"));
  assert.ok(s.properties.constraints.required.includes("claimEvidenceRequired"));
  assert.ok(s.properties.constraints.required.includes("maxScenes"));
  assert.ok(s.properties.constraints.required.includes("maxShotsPerScene"));
  assert.ok(s.properties.vocabularies.required.includes("toneValues"));
  assert.ok(s.properties.vocabularies.required.includes("narrativeStructureValues"));
  assert.ok(s.properties.vocabularies.required.includes("hookTypeValues"));
  assert.ok(s.properties.vocabularies.required.includes("ctaStyleValues"));
  assert.ok(s.properties.vocabularies.required.includes("visualStyleValues"));
  assert.ok(s.properties.vocabularies.required.includes("scenePurposeValues"));
  assert.ok(s.properties.structure.required.includes("recommendedSceneSequence"));
  assert.ok(s.properties.structure.required.includes("sceneTemplates"));
  assert.ok(s.properties.structure.required.includes("shotGuidance"));
});