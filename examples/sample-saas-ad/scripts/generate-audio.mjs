#!/usr/bin/env node
/**
 * Generate placeholder audio files for sample project.
 * Creates minimal WAV files with silence. Replace with actual audio for rendering.
 */

import { writeFile, mkdir } from "node:fs/promises";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const OUT_DIR = resolve(__dirname, "../../placeholder-assets/audio");

// Create a minimal WAV file (44.1kHz, 16-bit, stereo, 1 second of silence)
function createWavHeader(sampleRate = 44100, channels = 2, bitsPerSample = 16, durationSeconds = 1) {
  const byteRate = sampleRate * channels * bitsPerSample / 8;
  const blockAlign = channels * bitsPerSample / 8;
  const dataSize = sampleRate * blockAlign * durationSeconds;
  const fileSize = 36 + dataSize;

  const buffer = Buffer.alloc(44 + dataSize);
  
  // RIFF header
  buffer.write("RIFF", 0);
  buffer.writeUInt32LE(fileSize, 4);
  buffer.write("WAVE", 8);
  
  // fmt chunk
  buffer.write("fmt ", 12);
  buffer.writeUInt32LE(16, 16); // chunk size
  buffer.writeUInt16LE(1, 20); // audio format (PCM)
  buffer.writeUInt16LE(channels, 22);
  buffer.writeUInt32LE(sampleRate, 24);
  buffer.writeUInt32LE(byteRate, 28);
  buffer.writeUInt16LE(blockAlign, 32);
  buffer.writeUInt16LE(bitsPerSample, 34);
  
  // data chunk
  buffer.write("data", 36);
  buffer.writeUInt32LE(dataSize, 40);
  
  // Silence data (already zeroed)
  return buffer;
}

const audioFiles = [
  { name: "music-bed.wav", duration: 30 },      // 30 second music bed
  { name: "terminal-error.wav", duration: 1 },   // Short error sound
  { name: "click.wav", duration: 0.5 },          // Click
  { name: "hit.wav", duration: 0.5 },            // Hit/impact
  { name: "transition.wav", duration: 1 },       // Transition whoosh
  { name: "keystroke.wav", duration: 0.3 },      // Keystroke
  { name: "success.wav", duration: 0.5 },        // Success chime
  { name: "counter.wav", duration: 0.3 },        // Counter tick
  { name: "closing.wav", duration: 1 }           // Closing resolution
];

async function main() {
  await mkdir(OUT_DIR, { recursive: true });

  for (const file of audioFiles) {
    const wav = createWavHeader(44100, 2, 16, file.duration);
    await writeFile(join(OUT_DIR, file.name), wav);
    console.log(`Generated ${file.name} (${file.duration}s silence)`);
  }

  console.log("\nNote: These are placeholder silence files. Replace with actual audio for rendering.");
  console.log("Recommended sources: CC0 audio from Freesound.org or original recordings.");
}

main().catch(console.error);