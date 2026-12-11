import test from "node:test";
import assert from "node:assert/strict";
import { parseFfmpegEncoders, parseFfmpegDecoders, parseFfmpegHwaccels, detectHardware } from "../../scripts/hardware/detect.mjs";
import { buildCapabilityRegistry, selectBackend, resolveExecutionProfile } from "../../scripts/hardware/registry.mjs";

const ENC_FIXTURE = `
Encoders:
 V..... = Video
 V.F... = Video (incomplete format)
 A..... = Audio
 .S.... = Subtitle
 ------
 V..... = Video
 V....D libx264              libx264 H.264 / AVC / MPEG-4 part 10 (codec h264)
 V....D h264_nvenc           NVIDIA NVENC H.264 encoder (codec h264)
 V....D h264_vaapi           H.264/AVC (VAAPI) (codec h264)
 A....D aac                  AAC (Advanced Audio Coding)
`;
const DEC_FIXTURE = `
Decoders:
 V..... = Video
 ------
 V....D h264                  H.264 / AVC / MPEG-4 part 10
 V....D h264_cuvid            H264 (CUVID) (codec h264)
 V....D hevc                 H.265 / HEVC (codec hevc)
`;
const HWACCEL_FIXTURE = `Hardware acceleration methods:\nvdpau\ncuda\n\n`;

test("parsers: encoders/decoders/hwaccels extracted from ffmpeg listings", () => {
  const enc = parseFfmpegEncoders(ENC_FIXTURE);
  assert.ok(enc.some(e => e.name === "libx264" && e.codec === "h264"));
  assert.ok(enc.some(e => e.name === "h264_nvenc"));
  assert.ok(enc.some(e => e.name === "aac" && e.type === "audio"));
  const dec = parseFfmpegDecoders(DEC_FIXTURE);
  assert.ok(dec.some(d => d.name === "h264_cuvid" && d.codec === "h264"));
  assert.deepEqual(parseFfmpegHwaccels(HWACCEL_FIXTURE), ["vdpau", "cuda"]);
  assert.deepEqual(parseFfmpegHwaccels("garbage\nnothing here"), []);
});

function fakeRegistry({ hwStatus = "unavailable", decodeStatus = "detected" } = {}) {
  return {
    capabilities: [
      { id: "encoding:libx264", category: "video-encoding", backend: "cpu", encoder: "libx264", codec: "h264", status: "supported" },
      { id: "encoding:libx265", category: "video-encoding", backend: "cpu", encoder: "libx265", codec: "hevc", status: "supported" },
      { id: "encoding:h264_nvenc", category: "video-encoding", backend: "nvenc", encoder: "h264_nvenc", codec: "h264", status: hwStatus },
      { id: "decoding:cuda", category: "video-decoding", backend: "cuda", codec: null, status: decodeStatus },
      { id: "rendering:remotion-browser", category: "rendering", backend: "chromium", codec: null, status: "supported" }
    ]
  };
}

test("selection: cpu profile forces software encoder", () => {
  const sel = selectBackend({ profile: "cpu", operation: "encode", codec: "h264", registry: fakeRegistry({ hwStatus: "verified" }) });
  assert.equal(sel.backend, "cpu");
  assert.equal(sel.encoder, "libx264");
});

test("selection: auto picks verified hardware, falls back to CPU otherwise", () => {
  const hw = selectBackend({ profile: "auto", operation: "encode", codec: "h264", registry: fakeRegistry({ hwStatus: "verified" }) });
  assert.equal(hw.encoder, "h264_nvenc");
  assert.equal(hw.verified, true);
  assert.equal(hw.fallback, null);

  const sw = selectBackend({ profile: "auto", operation: "encode", codec: "h264", registry: fakeRegistry({ hwStatus: "supported" }) });
  assert.equal(sw.backend, "cpu");
  assert.match(sw.fallback, /no verified hardware encoder/);
});

test("selection: gpu profile requires verified backend and never pretends", () => {
  assert.throws(
    () => selectBackend({ profile: "gpu", operation: "encode", codec: "h264", registry: fakeRegistry({ hwStatus: "supported" }) }),
    (e) => e.code === "GPU_UNAVAILABLE"
  );
  const ok = selectBackend({ profile: "gpu", operation: "encode", codec: "h264", registry: fakeRegistry({ hwStatus: "verified" }) });
  assert.equal(ok.encoder, "h264_nvenc");
  assert.throws(
    () => selectBackend({ profile: "gpu", operation: "encode", codec: "h264", registry: fakeRegistry({ hwStatus: "verified" }), preferredEncoder: "h264_vaapi" }),
    (e) => e.code === "GPU_UNAVAILABLE"
  );
});

test("selection: decode verified hwaccel in auto, gpu throws without verified decoder", () => {
  const sel = selectBackend({ profile: "auto", operation: "decode", registry: fakeRegistry({ decodeStatus: "verified" }) });
  assert.equal(sel.hwaccel, "cuda");
  assert.throws(
    () => selectBackend({ profile: "gpu", operation: "decode", registry: fakeRegistry({ decodeStatus: "detected" }) }),
    (e) => e.code === "GPU_UNAVAILABLE"
  );
});

test("profile resolution precedence: cli > config > auto", () => {
  assert.deepEqual(resolveExecutionProfile({ cliProfile: "cpu", configProfile: "gpu" }), { profile: "cpu", source: "cli flag" });
  assert.deepEqual(resolveExecutionProfile({ configProfile: "gpu" }), { profile: "gpu", source: "config executionProfile" });
  assert.deepEqual(resolveExecutionProfile({}), { profile: "auto", source: "default (auto)" });
  assert.throws(() => resolveExecutionProfile({ cliProfile: "turbo" }), /Invalid execution profile/);
});

test("registry: remotion rendering is never reported GPU-accelerated; detected != verified", () => {
  const detection = {
    platform: "linux", arch: "x64",
    cpu: { model: "FakeCPU", logicalCores: 4 },
    memory: { totalBytes: 1000, freeBytes: 500 },
    gpu: { devices: [{ vendor: "nvidia", model: "FakeGPU", driverVersion: "1.0", source: "nvidia-smi" }], present: true, runtimes: { cuda: { available: true, version: "12.0" }, rocm: { available: false, version: null }, metal: { available: false, version: null } } },
    ffmpeg: {
      available: true, version: "7.0.2",
      encoders: [{ name: "libx264", codec: "h264" }, { name: "h264_nvenc", codec: "h264" }],
      decoders: [],
      hwaccels: ["cuda"]
    }
  };
  const reg = buildCapabilityRegistry(detection);
  const nvenc = reg.capabilities.find(c => c.id === "encoding:h264_nvenc");
  assert.equal(nvenc.status, "supported", "listed + device present = supported, NOT verified");
  assert.equal(nvenc.verificationStatus, "not-run");
  const remotion = reg.capabilities.find(c => c.id === "rendering:remotion-browser");
  assert.match(remotion.limitations.join(" "), /not.*GPU-accelerated|does not GPU-accelerate/i);
  const verifiedReg = buildCapabilityRegistry(detection, { h264_nvenc: { verified: true, detail: "tiny encode ok" } });
  assert.equal(verifiedReg.capabilities.find(c => c.id === "encoding:h264_nvenc").status, "verified");
});

test("live detection smoke: cpu-only host reports capabilities without crashing", async () => {
  const detection = await detectHardware();
  assert.ok(detection.cpu.logicalCores >= 1);
  assert.ok(detection.memory.totalBytes > 0);
  assert.ok(Array.isArray(detection.ffmpeg.encoders));
  const registry = buildCapabilityRegistry(detection);
  assert.ok(registry.capabilities.some(c => c.id === "rendering:remotion-browser"));
  assert.ok(registry.capabilities.some(c => c.id === "encoding:libx264"));
  // Whatever this host has, selection must be consistent with the registry.
  const sel = selectBackend({ profile: "auto", operation: "encode", codec: "h264", registry });
  assert.ok(sel.encoder);
});
