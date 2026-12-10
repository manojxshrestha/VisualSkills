import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

import {
  DELIVERY_CLASS_FINAL,
  DELIVERY_CLASS_PREVIEW,
  DELIVERY_PROFILE_SCHEMA_VERSION,
  VisualSkillsDeliveryProfileError,
  isFinalDeliveryProfile,
  isPreviewProfile,
  loadDeliveryProfiles,
  resolveDeliveryProfile,
  resolveFinalDeliveryProfile
} from "../../scripts/delivery/profile.mjs";

const documentUrl = new URL(
  "../../config/delivery-profiles.json",
  import.meta.url
);

const actualDocument = JSON.parse(readFileSync(documentUrl, "utf8"));

const EXPECTED_PROFILE_IDS = [
  "social-vertical-1080p",
  "social-landscape-1080p",
  "broadcast-landscape-1080p",
  "preview-vertical-720p",
  "preview-landscape-720p"
];

const EXPECTED_FINAL_PROFILE_IDS = [
  "social-vertical-1080p",
  "social-landscape-1080p",
  "broadcast-landscape-1080p"
];

const EXPECTED_PREVIEW_PROFILE_IDS = [
  "preview-vertical-720p",
  "preview-landscape-720p"
];

/**
 * Return an isolated JSON-compatible copy of the real profile document.
 *
 * Invalid-case tests must mutate only this copy, never the parsed source
 * fixture shared by the suite.
 *
 * @returns {typeof actualDocument}
 */
function copyDocument() {
  return structuredClone(actualDocument);
}

/**
 * Assert that a function throws VisualSkillsDeliveryProfileError with the
 * expected error code.
 *
 * @param {() => unknown} operation
 * @param {string} expectedCode
 * @param {RegExp} [messagePattern]
 */
function assertProfileError(operation, expectedCode, messagePattern) {
  assert.throws(operation, (error) => {
    assert.ok(
      error instanceof VisualSkillsDeliveryProfileError,
      `Expected VisualSkillsDeliveryProfileError, received ${error?.constructor?.name ?? typeof error}`
    );
    assert.equal(error.code, expectedCode);

    if (messagePattern) {
      assert.match(error.message, messagePattern);
    }

    return true;
  });
}

test("the actual five delivery profiles load successfully", () => {
  const loaded = loadDeliveryProfiles(copyDocument());

  assert.equal(loaded.schemaVersion, DELIVERY_PROFILE_SCHEMA_VERSION);
  assert.equal(loaded.profileIds.length, 5);
  assert.equal(loaded.listProfiles().length, 5);

  for (const profile of loaded.listProfiles()) {
    assert.ok(EXPECTED_PROFILE_IDS.includes(profile.id));
    assert.ok(
      profile.deliveryClass === DELIVERY_CLASS_FINAL ||
        profile.deliveryClass === DELIVERY_CLASS_PREVIEW
    );

    assert.ok(Number.isInteger(profile.dimensions.width));
    assert.ok(profile.dimensions.width > 0);
    assert.ok(Number.isInteger(profile.dimensions.height));
    assert.ok(profile.dimensions.height > 0);
    assert.equal(profile.dimensions.unit, "pixels");

    assert.ok(profile.frameRate.value > 0);
    assert.equal(profile.frameRate.unit, "fps");

    assert.equal(typeof profile.container, "string");
    assert.notEqual(profile.container.length, 0);
    assert.equal(typeof profile.videoCodec, "string");
    assert.notEqual(profile.videoCodec.length, 0);
    assert.equal(typeof profile.pixelFormat, "string");
    assert.notEqual(profile.pixelFormat.length, 0);
    assert.equal(typeof profile.audioCodec, "string");
    assert.notEqual(profile.audioCodec.length, 0);

    assert.equal(
      profile.audio.integratedLoudnessTarget.unit,
      "LUFS"
    );
    assert.equal(
      profile.audio.integratedLoudnessTarget.tolerance.unit,
      "LU"
    );
    assert.equal(profile.audio.truePeakLimit.unit, "dBTP");
    assert.equal(profile.audio.sampleRate.unit, "Hz");

    assert.equal("duration" in profile, false);
    assert.equal("maxDuration" in profile, false);
    assert.equal("durationConstraint" in profile, false);
  }
});

test("profile, final-delivery and preview ID lists are correct", () => {
  const loaded = loadDeliveryProfiles(copyDocument());

  assert.deepEqual(loaded.profileIds, EXPECTED_PROFILE_IDS);
  assert.deepEqual(
    loaded.finalProfileIds,
    EXPECTED_FINAL_PROFILE_IDS
  );
  assert.deepEqual(
    loaded.previewProfileIds,
    EXPECTED_PREVIEW_PROFILE_IDS
  );
});

test("profiles resolve by exact ID", () => {
  const document = copyDocument();
  const loaded = loadDeliveryProfiles(document);

  for (const expected of document.profiles) {
    const throughLoader = loaded.getProfile(expected.id);
    const throughConvenienceFunction = resolveDeliveryProfile(
      document,
      expected.id
    );

    assert.deepEqual(throughLoader, expected);
    assert.deepEqual(throughConvenienceFunction, expected);
    assert.notStrictEqual(throughLoader, expected);
    assert.notStrictEqual(throughConvenienceFunction, expected);
  }

  const vertical = loaded.getProfile("social-vertical-1080p");

  assert.equal(vertical.id, "social-vertical-1080p");
  assert.equal(vertical.deliveryClass, DELIVERY_CLASS_FINAL);
  assert.deepEqual(vertical.dimensions, {
    width: 1080,
    height: 1920,
    aspectRatio: "9:16",
    unit: "pixels"
  });
  assert.equal(vertical.frameRate.value, 30);
  assert.equal(vertical.frameRate.unit, "fps");
  assert.equal(vertical.pixelFormat, "yuv420p");
  assert.equal(isFinalDeliveryProfile(vertical), true);
  assert.equal(isPreviewProfile(vertical), false);
});

test("unknown profile IDs throw PROFILE_NOT_FOUND", () => {
  const loaded = loadDeliveryProfiles(copyDocument());

  assertProfileError(
    () => loaded.getProfile("does-not-exist"),
    "PROFILE_NOT_FOUND",
    /does-not-exist/
  );

  assertProfileError(
    () => resolveDeliveryProfile(copyDocument(), "missing-profile"),
    "PROFILE_NOT_FOUND",
    /missing-profile/
  );
});

test("preview profiles cannot resolve as final delivery", () => {
  const document = copyDocument();
  const loaded = loadDeliveryProfiles(document);

  for (const id of EXPECTED_PREVIEW_PROFILE_IDS) {
    assertProfileError(
      () => loaded.getFinalDeliveryProfile(id),
      "PROFILE_NOT_FINAL_DELIVERY",
      /must not be used for final delivery/
    );

    assertProfileError(
      () => resolveFinalDeliveryProfile(document, id),
      "PROFILE_NOT_FINAL_DELIVERY",
      /must not be used for final delivery/
    );

    const preview = loaded.getProfile(id);
    assert.equal(preview.deliveryClass, DELIVERY_CLASS_PREVIEW);
    assert.equal(isPreviewProfile(preview), true);
    assert.equal(isFinalDeliveryProfile(preview), false);
  }
});

test("standalone final resolver accepts final profiles", () => {
  const profile = resolveFinalDeliveryProfile(
    copyDocument(),
    "social-vertical-1080p"
  );

  assert.equal(profile.deliveryClass, DELIVERY_CLASS_FINAL);
});

test("final profiles cannot resolve as preview profiles", () => {
  const loaded = loadDeliveryProfiles(copyDocument());

  for (const id of EXPECTED_FINAL_PROFILE_IDS) {
    assertProfileError(
      () => loaded.getPreviewProfile(id),
      "PROFILE_NOT_PREVIEW",
      /is not a preview profile/
    );

    const finalProfile = loaded.getFinalDeliveryProfile(id);
    assert.equal(finalProfile.deliveryClass, DELIVERY_CLASS_FINAL);
    assert.equal(isFinalDeliveryProfile(finalProfile), true);
    assert.equal(isPreviewProfile(finalProfile), false);
  }
});

test("unsupported schema versions are rejected", () => {
  const document = copyDocument();
  document.schemaVersion = "999.0";

  assertProfileError(
    () => loadDeliveryProfiles(document),
    "DELIVERY_PROFILE_SCHEMA_UNSUPPORTED",
    /schemaVersion/
  );
});

test("duplicate profile IDs are rejected", () => {
  const document = copyDocument();
  document.profiles[1].id = document.profiles[0].id;

  assertProfileError(
    () => loadDeliveryProfiles(document),
    "DELIVERY_PROFILE_DOCUMENT_INVALID",
    /Duplicate profile id/
  );
});

test("incorrect aspect ratios are rejected", async (t) => {
  await t.test("declared ratio does not match dimensions", () => {
    const document = copyDocument();
    document.profiles[0].dimensions.aspectRatio = "16:9";

    assertProfileError(
      () => loadDeliveryProfiles(document),
      "DELIVERY_PROFILE_DOCUMENT_INVALID",
      /does not match/
    );
  });

  await t.test("malformed aspect-ratio strings are rejected", () => {
    const document = copyDocument();
    document.profiles[0].dimensions.aspectRatio = "vertical";

    assertProfileError(
      () => loadDeliveryProfiles(document),
      "DELIVERY_PROFILE_DOCUMENT_INVALID",
      /aspectRatio/
    );
  });

  await t.test("zero-valued aspect-ratio components are rejected", () => {
    const document = copyDocument();
    document.profiles[0].dimensions.aspectRatio = "0:16";

    assertProfileError(
      () => loadDeliveryProfiles(document),
      "DELIVERY_PROFILE_DOCUMENT_INVALID",
      /aspectRatio/
    );
  });
});

test("unknown fields and duration fields are rejected", async (t) => {
  await t.test("unknown top-level document field", () => {
    const document = copyDocument();
    document.unexpected = true;

    assertProfileError(
      () => loadDeliveryProfiles(document),
      "DELIVERY_PROFILE_DOCUMENT_INVALID",
      /unexpected is not a supported field/
    );
  });

  await t.test("unknown profile field", () => {
    const document = copyDocument();
    document.profiles[0].unexpected = true;

    assertProfileError(
      () => loadDeliveryProfiles(document),
      "DELIVERY_PROFILE_DOCUMENT_INVALID",
      /unexpected is not a supported field/
    );
  });

  await t.test("unknown nested dimensions field", () => {
    const document = copyDocument();
    document.profiles[0].dimensions.orientation = "vertical";

    assertProfileError(
      () => loadDeliveryProfiles(document),
      "DELIVERY_PROFILE_DOCUMENT_INVALID",
      /orientation is not a supported field/
    );
  });

  await t.test("fixed duration field", () => {
    const document = copyDocument();
    document.profiles[0].duration = 30;

    assertProfileError(
      () => loadDeliveryProfiles(document),
      "DELIVERY_PROFILE_DOCUMENT_INVALID",
      /duration is not a supported field/
    );
  });

  await t.test("maximum duration field", () => {
    const document = copyDocument();
    document.profiles[0].maxDuration = 60;

    assertProfileError(
      () => loadDeliveryProfiles(document),
      "DELIVERY_PROFILE_DOCUMENT_INVALID",
      /maxDuration is not a supported field/
    );
  });

  await t.test("duration constraint field", () => {
    const document = copyDocument();
    document.profiles[0].durationConstraint = "none";

    assertProfileError(
      () => loadDeliveryProfiles(document),
      "DELIVERY_PROFILE_DOCUMENT_INVALID",
      /durationConstraint is not a supported field/
    );
  });
});

test("missing required fields are rejected", async (t) => {
  const cases = [
    {
      name: "profile id",
      mutate(document) {
        delete document.profiles[0].id;
      },
      message: /profiles\[0\]\.id is required/
    },
    {
      name: "delivery class",
      mutate(document) {
        delete document.profiles[0].deliveryClass;
      },
      message: /deliveryClass is required/
    },
    {
      name: "dimensions",
      mutate(document) {
        delete document.profiles[0].dimensions;
      },
      message: /dimensions is required/
    },
    {
      name: "aspect ratio",
      mutate(document) {
        delete document.profiles[0].dimensions.aspectRatio;
      },
      message: /aspectRatio is required/
    },
    {
      name: "frame rate",
      mutate(document) {
        delete document.profiles[0].frameRate;
      },
      message: /frameRate is required/
    },
    {
      name: "video codec",
      mutate(document) {
        delete document.profiles[0].videoCodec;
      },
      message: /videoCodec is required/
    },
    {
      name: "pixel format",
      mutate(document) {
        delete document.profiles[0].pixelFormat;
      },
      message: /pixelFormat is required/
    },
    {
      name: "audio codec",
      mutate(document) {
        delete document.profiles[0].audioCodec;
      },
      message: /audioCodec is required/
    },
    {
      name: "integrated loudness target",
      mutate(document) {
        delete document.profiles[0].audio.integratedLoudnessTarget;
      },
      message: /integratedLoudnessTarget is required/
    },
    {
      name: "true-peak limit",
      mutate(document) {
        delete document.profiles[0].audio.truePeakLimit;
      },
      message: /truePeakLimit is required/
    },
    {
      name: "audio channels",
      mutate(document) {
        delete document.profiles[0].audio.channels;
      },
      message: /channels is required/
    },
    {
      name: "sample rate",
      mutate(document) {
        delete document.profiles[0].audio.sampleRate;
      },
      message: /sampleRate is required/
    }
  ];

  for (const invalidCase of cases) {
    await t.test(invalidCase.name, () => {
      const document = copyDocument();
      invalidCase.mutate(document);

      assertProfileError(
        () => loadDeliveryProfiles(document),
        "DELIVERY_PROFILE_DOCUMENT_INVALID",
        invalidCase.message
      );
    });
  }
});

test("mutating returned profiles and lists does not mutate source data or subsequent results", () => {
  const sourceDocument = copyDocument();
  const sourceSnapshot = structuredClone(sourceDocument);
  const loaded = loadDeliveryProfiles(sourceDocument);

  const first = loaded.getProfile("social-vertical-1080p");
  first.name = "Mutated name";
  first.deliveryClass = DELIVERY_CLASS_PREVIEW;
  first.dimensions.width = 1;
  first.audio.integratedLoudnessTarget.value = 0;

  const second = loaded.getProfile("social-vertical-1080p");

  assert.equal(second.name, "Social Vertical 1080p");
  assert.equal(second.deliveryClass, DELIVERY_CLASS_FINAL);
  assert.equal(second.dimensions.width, 1080);
  assert.equal(
    second.audio.integratedLoudnessTarget.value,
    -14
  );

  const listedOnce = loaded.listProfiles();
  listedOnce[0].name = "Mutated through listProfiles";
  listedOnce[0].audio.channels = 99;
  listedOnce.push(structuredClone(listedOnce[0]));

  const listedAgain = loaded.listProfiles();

  assert.equal(listedAgain.length, 5);
  assert.equal(listedAgain[0].name, "Social Vertical 1080p");
  assert.equal(listedAgain[0].audio.channels, 2);

  loaded.profileIds[0] = "mutated-profile-id";
  loaded.profileIds.push("another-id");
  loaded.finalProfileIds.length = 0;
  loaded.previewProfileIds.push("fake-preview");

  assert.equal(
    loaded.getProfile("social-vertical-1080p").id,
    "social-vertical-1080p"
  );
  assert.equal(
    loaded.getFinalDeliveryProfile("social-vertical-1080p").deliveryClass,
    DELIVERY_CLASS_FINAL
  );
  assert.equal(
    loaded.getPreviewProfile("preview-vertical-720p").deliveryClass,
    DELIVERY_CLASS_PREVIEW
  );

  assert.deepEqual(sourceDocument, sourceSnapshot);
  assert.deepEqual(actualDocument, sourceSnapshot);
});

test("invalid profile IDs, including whitespace-padded IDs, are rejected", async (t) => {
  const loaded = loadDeliveryProfiles(copyDocument());

  for (const invalidId of ["", " ", "\t", "\n", null, undefined, 42, {}, []]) {
    await t.test(`invalid ID ${JSON.stringify(invalidId)}`, () => {
      assertProfileError(
        () => loaded.getProfile(invalidId),
        "PROFILE_ID_INVALID",
        /non-empty/
      );
    });
  }

  await t.test("leading whitespace is not trimmed", () => {
    assertProfileError(
      () => loaded.getProfile(" social-vertical-1080p"),
      "PROFILE_NOT_FOUND",
      /No delivery profile/
    );
  });

  await t.test("trailing whitespace is not trimmed", () => {
    assertProfileError(
      () => loaded.getProfile("social-vertical-1080p "),
      "PROFILE_NOT_FOUND",
      /No delivery profile/
    );
  });

  await t.test("whitespace-padded ID is not accepted by convenience resolver", () => {
    assertProfileError(
      () =>
        resolveDeliveryProfile(
          copyDocument(),
          " preview-vertical-720p "
        ),
      "PROFILE_NOT_FOUND",
      /No delivery profile/
    );
  });

  await t.test("whitespace-padded document profile ID is rejected", () => {
    const document = copyDocument();
    document.profiles[0].id = " social-vertical-1080p ";

    assertProfileError(
      () => loadDeliveryProfiles(document),
      "DELIVERY_PROFILE_DOCUMENT_INVALID",
      /leading or trailing whitespace/
    );
  });
});
