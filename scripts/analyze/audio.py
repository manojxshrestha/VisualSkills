#!/usr/bin/env python3
"""
VisualSkills Audio Analysis — Librosa-based audio feature extraction.

Analyzes audio tracks from media files to extract:
- Tempo/BPM and beat/downbeat tracking
- Onset detection
- Musical key/chroma estimation
- Spectral features (centroid, bandwidth, rolloff, contrast, RMS, zero-crossing rate)
- Energy curve and silence/dialogue intervals (VAD)
- Section segmentation

Outputs deterministic AudioAnalysis JSON with stable an- IDs.

Usage:
    python3 audio.py --input media-index.json --asset-id src-01 --output audio-analysis.json
    python3 audio.py --input media-index.json --asset-id src-01 --output audio-analysis.json --config config.json

Input: MediaIndex JSON file with source entry for the asset
Output: AudioAnalysis JSON file
"""

import json
import sys
import argparse
import hashlib
import subprocess
import tempfile
import os
import warnings
from pathlib import Path
from typing import Dict, List, Optional, Any, Tuple
from dataclasses import dataclass, asdict

import numpy as np
import scipy.io.wavfile
import librosa
import librosa.feature
import librosa.onset
import librosa.beat
import librosa.effects

# Suppress librosa warnings for cleaner output
warnings.filterwarnings("ignore", category=UserWarning, module="librosa")

AUDIO_ANALYSIS_VERSION = "1.0"
AUDIO_ANALYSIS_SCHEMA_VERSION = "1.0"
TOOL_VERSION = f"librosa-{librosa.__version__}_numpy-{np.__version__}_scipy-{__import__('scipy').__version__}"


@dataclass
class TempoInfo:
    value: float
    confidence: Optional[float]
    confidenceSource: str
    method: str
    stability: Dict[str, Any]


@dataclass
class BeatInfo:
    index: int
    t: float
    confidence: Optional[float]
    confidenceSource: str
    method: str


@dataclass
class DownbeatInfo:
    index: int
    t: float
    confidence: Optional[float]
    confidenceSource: str
    method: str
    beatIndex: int
    barIndex: int


@dataclass
class SectionInfo:
    id: str
    type: str
    start: float
    end: float
    confidence: Optional[float]


@dataclass
class OnsetInfo:
    index: int
    t: float
    strength: float
    confidence: Optional[float]


@dataclass
class EventInfo:
    type: str
    t: float
    confidence: Optional[float]


def extract_audio_to_wav(input_path: str, output_path: str, target_sr: int = 44100) -> Dict[str, Any]:
    """Extract audio from media file to WAV using FFmpeg."""
    cmd = [
        "ffmpeg", "-hide_banner", "-nostats", "-loglevel", "error",
        "-i", input_path,
        "-vn", "-acodec", "pcm_s16le",
        "-ar", str(target_sr),
        "-ac", "1",  # mono for analysis
        "-y", output_path
    ]
    result = subprocess.run(cmd, capture_output=True, text=True, timeout=120)
    if result.returncode != 0:
        raise RuntimeError(f"FFmpeg audio extraction failed: {result.stderr}")
    
    # Get audio info
    info_cmd = [
        "ffprobe", "-v", "error", "-select_streams", "a:0",
        "-show_entries", "stream=codec_name,channels,sample_rate,duration",
        "-of", "json", input_path
    ]
    info_result = subprocess.run(info_cmd, capture_output=True, text=True)
    audio_info = {}
    if info_result.returncode == 0:
        data = json.loads(info_result.stdout)
        if data.get("streams"):
            s = data["streams"][0]
            audio_info = {
                "codec": s.get("codec_name"),
                "channels": s.get("channels"),
                "sampleRate": s.get("sample_rate"),
                "duration": s.get("duration")
            }
    return audio_info


def load_audio(wav_path: str) -> Tuple[np.ndarray, int]:
    """Load audio file using scipy."""
    sr, y = scipy.io.wavfile.read(wav_path)
    # Convert to float32 mono
    if y.dtype == np.int16:
        y = y.astype(np.float32) / 32768.0
    elif y.dtype == np.int32:
        y = y.astype(np.float32) / 2147483648.0
    elif y.dtype != np.float32:
        y = y.astype(np.float32)
    # Ensure mono
    if y.ndim > 1:
        y = np.mean(y, axis=1)
    return y, sr


def compute_tempo(y: np.ndarray, sr: int) -> TempoInfo:
    """Compute tempo/BPM using librosa."""
    try:
        onset_env = librosa.onset.onset_strength(y=y, sr=sr, aggregate=np.median)
        tempo, beats = librosa.beat.beat_track(onset_envelope=onset_env, sr=sr, units="time")
        # librosa returns tempo as a single float
        tempo_val = float(tempo) if np.isscalar(tempo) else float(tempo[0])
        # Confidence from onset strength at beat positions
        if len(beats) > 0:
            beat_frames = librosa.time_to_frames(beats, sr=sr)
            beat_frames = np.clip(beat_frames, 0, len(onset_env) - 1)
            confidences = onset_env[beat_frames.astype(int)]
            median_conf = float(np.median(confidences))
            # Normalize confidence to 0-1 range
            max_onset = float(np.max(onset_env)) if np.max(onset_env) > 0 else 1.0
            confidence = min(median_conf / max_onset, 1.0) if max_onset > 0 else 0.5
        else:
            confidence = 0.3
        
        # Stability analysis
        if len(beats) > 1:
            intervals = np.diff(beats)
            stability = {
                "meanInterval": float(np.mean(intervals)),
                "stdInterval": float(np.std(intervals)),
                "cvInterval": float(np.std(intervals) / np.mean(intervals)) if np.mean(intervals) > 0 else 0,
                "changes": []
            }
            # Detect tempo changes (segments with different BPM)
            if len(beats) > 10:
                window = len(beats) // 3
                for i in range(0, len(beats) - window, window // 2):
                    seg_beats = beats[i:i+window]
                    if len(seg_beats) > 2:
                        seg_intervals = np.diff(seg_beats)
                        seg_tempo = 60.0 / np.mean(seg_intervals) if np.mean(seg_intervals) > 0 else tempo_val
                        stability["changes"].append({
                            "startBeat": i,
                            "endBeat": i + window,
                            "tempo": float(seg_tempo),
                            "deviation": abs(float(seg_tempo) - tempo_val) / tempo_val if tempo_val > 0 else 0
                        })
        else:
            stability = {
                "meanInterval": 0.0,
                "stdInterval": 0.0,
                "cvInterval": 0.0,
                "changes": []
            }
        
        return TempoInfo(
            value=round(tempo_val, 2),
            confidence=round(confidence, 2),
            confidenceSource="derived",
            method="librosa.beat.beat_track(onset_strength)",
            stability=stability
        )
    except Exception as e:
        return TempoInfo(
            value=120.0,
            confidence=None,
            confidenceSource="unknown",
            method="librosa.beat.beat_track(fallback)",
            stability={"meanInterval": 0.0, "stdInterval": 0.0, "cvInterval": 0.0, "changes": []}
        )


def compute_beats_downbeats(y: np.ndarray, sr: int, tempo_info: TempoInfo) -> Tuple[List[BeatInfo], List[DownbeatInfo]]:
    """Compute beats and downbeats using librosa."""
    try:
        onset_env = librosa.onset.onset_strength(y=y, sr=sr, aggregate=np.median)
        tempo_val = tempo_info.value
        
        # Track beats with estimated tempo as prior
        beats = librosa.beat.beat_track(
            onset_envelope=onset_env, 
            sr=sr, 
            units="time",
            start_bpm=tempo_val,
            tightness=100
        )[1]
        
        beats = np.array(beats)
        beat_infos = []
        for i, t in enumerate(beats):
            # Confidence from onset strength at beat
            beat_frame = librosa.time_to_frames(t, sr=sr)
            beat_frame = min(int(beat_frame), len(onset_env) - 1)
            onset_strength = float(onset_env[beat_frame])
            max_onset = float(np.max(onset_env)) if np.max(onset_env) > 0 else 1.0
            confidence = min(onset_strength / max_onset, 1.0) if max_onset > 0 else 0.5
            
            beat_infos.append(BeatInfo(
                index=i,
                t=round(float(t), 3),
                confidence=round(confidence, 2),
                confidenceSource="derived",
                method="librosa.beat.beat_track"
            ))
        
        # Estimate downbeats using librosa's beat tracking with 4/4 assumption
        # Simple heuristic: downbeats every 4 beats
        downbeat_infos = []
        for i in range(0, len(beats), 4):
            bar_idx = i // 4
            if i < len(beats):
                downbeat_infos.append(DownbeatInfo(
                    index=len(downbeat_infos),
                    t=round(float(beats[i]), 3),
                    confidence=round(beat_infos[i].confidence * 0.8, 2) if i < len(beat_infos) else 0.4,
                    confidenceSource="derived",
                    method="librosa.beat.beat_track + 4/4 heuristic",
                    beatIndex=i,
                    barIndex=bar_idx
                ))
        
        return beat_infos, downbeat_infos
    except Exception as e:
        return [], []


def compute_sections(y: np.ndarray, sr: int) -> List[SectionInfo]:
    """Compute section segmentation using librosa."""
    try:
        # Use MFCC for section segmentation
        mfcc = librosa.feature.mfcc(y=y, sr=sr, n_mfcc=13)
        # Chroma for harmonic content
        chroma = librosa.feature.chroma_cqt(y=y, sr=sr)
        
        # Self-similarity matrix
        # Use librosa's segment function
        from librosa.segment import subsegment
        
        # Get boundaries using agglo clustering on chroma
        bound_frames = librosa.segment.agglomerative(chroma, k=8)
        bound_times = librosa.frames_to_time(bound_frames, sr=sr)
        
        # Add start and end, sort and deduplicate
        duration = len(y) / sr
        all_bounds = np.concatenate([[0], bound_times, [duration]])
        # Sort and remove duplicates (within small epsilon)
        all_bounds = np.unique(np.round(all_bounds, 6))
        # Ensure we have at least start and end
        if all_bounds[0] > 0:
            all_bounds = np.concatenate([[0], all_bounds])
        if all_bounds[-1] < duration:
            all_bounds = np.concatenate([all_bounds, [duration]])
        
        sections = []
        section_types = ["intro", "verse", "chorus", "verse", "chorus", "bridge", "chorus", "outro"]
        sec_idx = 0
        for i in range(len(all_bounds) - 1):
            start = float(all_bounds[i])
            end = float(all_bounds[i + 1])
            # Skip zero-length sections (also check after rounding to 3 decimals)
            start_rounded = round(start, 3)
            end_rounded = round(end, 3)
            if end_rounded <= start_rounded:
                continue
            sec_type = section_types[min(sec_idx, len(section_types) - 1)]
            sections.append(SectionInfo(
                id=f"sec-{sec_idx+1}",
                type=sec_type,
                start=start_rounded,
                end=end_rounded,
                confidence=0.5  # librosa doesn't provide direct confidence for sections
            ))
            sec_idx += 1
        
        # Ensure at least one section
        if not sections:
            sections.append(SectionInfo(
                id="sec-1",
                type="full",
                start=0.0,
                end=round(duration, 3),
                confidence=0.3
            ))
        
        return sections
    except Exception as e:
        duration = len(y) / sr
        return [SectionInfo(
            id="sec-1",
            type="full",
            start=0.0,
            end=round(duration, 3),
            confidence=0.3
        )]


def compute_onsets(y: np.ndarray, sr: int) -> List[OnsetInfo]:
    """Compute onset detection using librosa."""
    try:
        onset_frames = librosa.onset.onset_detect(y=y, sr=sr, units="frames", backtrack=True)
        onset_times = librosa.frames_to_time(onset_frames, sr=sr)
        onset_env = librosa.onset.onset_strength(y=y, sr=sr, aggregate=np.median)
        
        onsets = []
        max_onset = float(np.max(onset_env)) if np.max(onset_env) > 0 else 1.0
        for i, (frame, t) in enumerate(zip(onset_frames, onset_times)):
            frame = min(int(frame), len(onset_env) - 1)
            strength = float(onset_env[frame])
            confidence = min(strength / max_onset, 1.0) if max_onset > 0 else 0.5
            onsets.append(OnsetInfo(
                index=i,
                t=round(float(t), 3),
                strength=round(strength, 4),
                confidence=round(confidence, 2)
            ))
        return onsets
    except Exception as e:
        return []


def compute_spectral_features(y: np.ndarray, sr: int) -> Dict[str, List[float]]:
    """Compute spectral features over time."""
    try:
        # Spectral centroid
        centroid = librosa.feature.spectral_centroid(y=y, sr=sr)[0]
        # Spectral bandwidth
        bandwidth = librosa.feature.spectral_bandwidth(y=y, sr=sr)[0]
        # Spectral rolloff
        rolloff = librosa.feature.spectral_rolloff(y=y, sr=sr)[0]
        # Spectral contrast
        contrast = librosa.feature.spectral_contrast(y=y, sr=sr)
        # RMS energy
        rms = librosa.feature.rms(y=y)[0]
        # Zero crossing rate
        zcr = librosa.feature.zero_crossing_rate(y)[0]
        
        # Convert to time-series with timestamps
        times = librosa.frames_to_time(np.arange(len(centroid)), sr=sr)
        
        # Downsample for storage (keep every 10th frame to reduce size)
        stride = max(1, len(centroid) // 1000)
        indices = np.arange(0, len(centroid), stride)
        
        return {
            "centroid": [round(float(centroid[i]), 2) for i in indices],
            "bandwidth": [round(float(bandwidth[i]), 2) for i in indices],
            "rolloff": [round(float(rolloff[i]), 2) for i in indices],
            "contrast": [[round(float(c), 2) for c in contrast[:, i]] for i in indices],
            "rms": [round(float(rms[i]), 6) for i in indices],
            "zcr": [round(float(zcr[i]), 6) for i in indices],
            "times": [round(float(times[i]), 3) for i in indices]
        }
    except Exception as e:
        return {
            "centroid": [], "bandwidth": [], "rolloff": [], 
            "contrast": [], "rms": [], "zcr": [], "times": []
        }


def compute_energy_and_silence(y: np.ndarray, sr: int) -> Tuple[List[Dict], List[Dict], List[Dict]]:
    """Compute energy curve, dialogue intervals (VAD), and silence intervals."""
    try:
        # RMS energy over time
        rms = librosa.feature.rms(y=y, frame_length=2048, hop_length=512)[0]
        times = librosa.frames_to_time(np.arange(len(rms)), sr=sr, hop_length=512)
        
        # Energy curve (downsampled)
        energy_curve = []
        stride = max(1, len(rms) // 500)
        for i in range(0, len(rms), stride):
            energy_curve.append({
                "t": round(float(times[i]), 3),
                "rms": round(float(rms[i]), 6)
            })
        
        # Simple VAD: threshold on RMS
        rms_normalized = rms / (np.max(rms) + 1e-10)
        speech_threshold = 0.02
        is_speech = rms_normalized > speech_threshold
        
        # Find speech intervals
        dialogue_intervals = []
        in_speech = False
        start_idx = 0
        for i, speech in enumerate(is_speech):
            if speech and not in_speech:
                in_speech = True
                start_idx = i
            elif not speech and in_speech:
                in_speech = False
                start_t = float(times[start_idx])
                end_t = float(times[i])
                if end_t - start_t >= 0.3:  # Minimum 300ms
                    dialogue_intervals.append({
                        "start": round(start_t, 3),
                        "end": round(end_t, 3)
                    })
        if in_speech:
            start_t = float(times[start_idx])
            end_t = float(times[-1])
            if end_t - start_t >= 0.3:
                dialogue_intervals.append({
                    "start": round(start_t, 3),
                    "end": round(end_t, 3)
                })
        
        # Silence intervals (inverse of speech)
        silence_intervals = []
        prev_end = 0.0
        for interval in dialogue_intervals:
            if interval["start"] > prev_end:
                silence_intervals.append({
                    "start": round(prev_end, 3),
                    "end": round(interval["start"], 3)
                })
            prev_end = interval["end"]
        duration = float(times[-1])
        if prev_end < duration:
            silence_intervals.append({
                "start": round(prev_end, 3),
                "end": round(duration, 3)
            })
        
        return energy_curve, dialogue_intervals, silence_intervals
    except Exception as e:
        duration = len(y) / sr
        return [], [], [{"start": 0.0, "end": round(duration, 3)}]


def compute_events(y: np.ndarray, sr: int, beats: List[BeatInfo], onsets: List[OnsetInfo]) -> List[EventInfo]:
    """Detect musical events (drops, risers, breakdowns, climaxes)."""
    try:
        events = []
        
        # Simple heuristic: large onset clusters = drops/climaxes
        # Large gaps in beats = breakdowns
        if len(beats) > 4:
            beat_times = np.array([b.t for b in beats])
            beat_intervals = np.diff(beat_times)
            median_interval = np.median(beat_intervals)
            
            # Breakdown: interval significantly longer than median
            for i, interval in enumerate(beat_intervals):
                if interval > median_interval * 2.5:
                    events.append(EventInfo(
                        type="breakdown",
                        t=round(float(beat_times[i] + interval / 2), 3),
                        confidence=0.4
                    ))
            
            # Drop: look for onset density spikes
            if len(onsets) > 10:
                onset_times = np.array([o.t for o in onsets])
                # Windowed onset density
                window = 2.0  # 2 second window
                for i in range(0, len(onset_times) - 5, 5):
                    window_onsets = onset_times[i:i+10]
                    if len(window_onsets) > 5:
                        density = len(window_onsets) / window
                        # High density = potential drop/climax
                        if density > 8:  # More than 8 onsets in 2 seconds
                            events.append(EventInfo(
                                type="climax",
                                t=round(float(window_onsets[0]), 3),
                                confidence=0.35
                            ))
        
        # Riser: sustained spectral centroid rise
        try:
            centroid = librosa.feature.spectral_centroid(y=y, sr=sr)[0]
            centroid_times = librosa.frames_to_time(np.arange(len(centroid)), sr=sr)
            # Find sustained increases
            for i in range(len(centroid) - 20):
                segment = centroid[i:i+20]
                if segment[-1] > segment[0] * 1.5:
                    events.append(EventInfo(
                        type="riser",
                        t=round(float(centroid_times[i + 10]), 3),
                        confidence=0.3
                    ))
                    break  # Only one riser
        except:
            pass
        
        return events
    except Exception as e:
        return []


def compute_musical_key(y: np.ndarray, sr: int) -> Dict[str, Any]:
    """Estimate musical key using chroma."""
    try:
        chroma = librosa.feature.chroma_cqt(y=y, sr=sr)
        # Average chroma over time
        chroma_mean = np.mean(chroma, axis=1)
        # Key profiles (Krumhansl-Schmuckler)
        major_profile = np.array([6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88])
        minor_profile = np.array([6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17])
        
        keys = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"]
        
        # Correlate with profiles for each key rotation
        major_scores = []
        minor_scores = []
        for i in range(12):
            rot_major = np.roll(major_profile, i)
            rot_minor = np.roll(minor_profile, i)
            major_scores.append(np.corrcoef(chroma_mean, rot_major)[0, 1])
            minor_scores.append(np.corrcoef(chroma_mean, rot_minor)[0, 1])
        
        best_major_idx = np.argmax(major_scores)
        best_minor_idx = np.argmax(minor_scores)
        
        if major_scores[best_major_idx] > minor_scores[best_minor_idx]:
            key = keys[best_major_idx]
            mode = "major"
            confidence = float(max(0, major_scores[best_major_idx]))
        else:
            key = keys[best_minor_idx]
            mode = "minor"
            confidence = float(max(0, minor_scores[best_minor_idx]))
        
        return {
            "key": key,
            "mode": mode,
            "confidence": round(confidence, 2),
            "confidenceSource": "derived",
            "method": "librosa.chroma_cqt + Krumhansl-Schmuckler"
        }
    except Exception as e:
        return {
            "key": "C",
            "mode": "major",
            "confidence": None,
            "confidenceSource": "unknown",
            "method": "fallback"
        }


def generate_analysis_id(source_sha256: str, tool_version: str, params: Dict, payload_sha256: str) -> str:
    """Generate deterministic analysisId (an- prefix)."""
    content = f"{source_sha256}{tool_version}{json.dumps(params, sort_keys=True)}{payload_sha256}"
    hash_val = hashlib.sha256(content.encode()).hexdigest()[:16]
    return f"an-{hash_val}"


def generate_deterministic_timestamp(seed: str) -> str:
    """Generate deterministic ISO timestamp from seed."""
    hash_val = 0
    for ch in seed:
        hash_val = ((hash_val << 5) - hash_val) + ord(ch)
        hash_val &= 0xFFFFFFFF
    base_time = 1700000000000  # 2023-11-14
    offset = abs(hash_val) % 86400000
    from datetime import datetime, timezone
    return datetime.fromtimestamp((base_time + offset) / 1000, tz=timezone.utc).isoformat().replace("+00:00", "Z")


def analyze_audio(input_media_index: str, asset_id: str, output_path: str, project_root: str, config: Optional[Dict] = None) -> Dict[str, Any]:
    """Main analysis function."""
    # Load MediaIndex
    with open(input_media_index, "r") as f:
        media_index = json.load(f)
    
    # Find source
    source = None
    for s in media_index.get("sources", []):
        if s.get("assetId") == asset_id:
            source = s
            break
    
    if not source:
        raise ValueError(f"Asset {asset_id} not found in MediaIndex")
    
    if not source.get("readable", False):
        raise ValueError(f"Asset {asset_id} is not readable")
    
    if not source.get("hasAudio", False):
        raise ValueError(f"Asset {asset_id} has no audio stream")
    
    source_path = os.path.join(project_root, source["path"])
    if not os.path.exists(source_path):
        raise ValueError(f"Source file not found: {source_path}")
    
    source_sha256 = source["sha256"]
    if not source_sha256 or not source_sha256.startswith("sha256:"):
        raise ValueError(f"Invalid SHA256 for asset {asset_id}")
    
    # Extract audio to temporary WAV
    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp:
        wav_path = tmp.name
    
    try:
        audio_info = extract_audio_to_wav(source_path, wav_path)
        y, sr = load_audio(wav_path)
        duration = len(y) / sr
        
        # Compute all features
        tempo_info = compute_tempo(y, sr)
        beat_infos, downbeat_infos = compute_beats_downbeats(y, sr, tempo_info)
        sections = compute_sections(y, sr)
        onset_infos = compute_onsets(y, sr)
        spectral = compute_spectral_features(y, sr)
        energy_curve, dialogue_intervals, silence_intervals = compute_energy_and_silence(y, sr)
        events = compute_events(y, sr, beat_infos, onset_infos)
        key_info = compute_musical_key(y, sr)
        
        # Build payload
        payload = {
            "duration": round(duration, 3),
            "sampleRate": sr,
            "channels": 1,
            "tempo": asdict(tempo_info),
            "beats": [asdict(b) for b in beat_infos],
            "downbeats": [asdict(d) for d in downbeat_infos],
            "sections": [asdict(s) for s in sections],
            "onsets": [asdict(o) for o in onset_infos],
            "spectral": spectral,
            "energyCurve": energy_curve,
            "dialogueIntervals": dialogue_intervals,
            "silenceIntervals": silence_intervals,
            "events": [asdict(e) for e in events],
            "musicalKey": key_info
        }
        
        # Canonicalize payload for hashing
        payload_canonical = json.dumps(payload, sort_keys=True, separators=(",", ":"))
        payload_sha256 = hashlib.sha256(payload_canonical.encode()).hexdigest()
        
        # Analysis parameters
        params = {
            "targetSampleRate": 44100,
            "hopLength": 512,
            "nMfcc": 13,
            "sectionCount": 8
        }
        
        # Generate analysisId
        analysis_id = generate_analysis_id(
            source_sha256, TOOL_VERSION, params, payload_sha256
        )
        
        # Execution metadata
        execution = {
            "analyzedAt": generate_deterministic_timestamp(analysis_id),
            "host": os.uname().sysname,
            "tool": "librosa",
            "toolVersion": TOOL_VERSION,
            "pythonVersion": f"{sys.version_info.major}.{sys.version_info.minor}.{sys.version_info.micro}"
        }
        
        # Warnings
        warnings_list = []
        if len(beat_infos) == 0:
            warnings_list.append("No beats detected")
        if len(sections) <= 1:
            warnings_list.append("Only one section detected")
        if tempo_info.confidence is None or tempo_info.confidence < 0.4:
            warnings_list.append("Low tempo confidence")
        
        # Build AudioAnalysis object
        audio_analysis = {
            "audioAnalysisSchemaVersion": AUDIO_ANALYSIS_SCHEMA_VERSION,
            "analysisId": analysis_id,
            "source": {
                "assetId": asset_id,
                "sha256": source_sha256,
                "path": source["path"],
                "durationSeconds": source["durationSeconds"]
            },
            "payload": payload,
            "payloadSha256": f"sha256:{payload_sha256}",
            "config": params,
            "execution": execution,
            "warnings": warnings_list
        }
        
        # Validate
        validation = validate_audio_analysis(audio_analysis)
        if not validation["valid"]:
            raise ValueError(f"Invalid AudioAnalysis: {validation['errors']}")
        
        # Save
        with open(output_path, "w") as f:
            json.dump(audio_analysis, f, indent=2, sort_keys=True)
        
        return audio_analysis
        
    finally:
        # Clean up temp file
        if os.path.exists(wav_path):
            os.unlink(wav_path)


def validate_audio_analysis(analysis: Dict[str, Any]) -> Dict[str, Any]:
    """Validate AudioAnalysis against schema."""
    errors = []
    
    if not analysis:
        errors.append("AudioAnalysis is null or undefined")
        return {"valid": False, "errors": errors}
    
    # Schema version
    if analysis.get("audioAnalysisSchemaVersion") != AUDIO_ANALYSIS_SCHEMA_VERSION:
        errors.append(f"Invalid audioAnalysisSchemaVersion: expected '{AUDIO_ANALYSIS_SCHEMA_VERSION}', got '{analysis.get('audioAnalysisSchemaVersion')}'")
    
    # analysisId format
    analysis_id = analysis.get("analysisId")
    if not analysis_id or not analysis_id.startswith("an-"):
        errors.append("analysisId must start with 'an-'")
    
    # Source
    source = analysis.get("source")
    if not source:
        errors.append("Missing source")
    else:
        if not source.get("assetId"):
            errors.append("source: missing assetId")
        if not source.get("sha256") or not source["sha256"].startswith("sha256:"):
            errors.append("source: invalid sha256")
    
    # Payload
    payload = analysis.get("payload")
    if not payload:
        errors.append("Missing payload")
    else:
        # Required payload fields
        required = ["duration", "sampleRate", "tempo", "beats", "downbeats", "sections", "onsets", "spectral", "energyCurve", "dialogueIntervals", "silenceIntervals", "events", "musicalKey"]
        for field in required:
            if field not in payload:
                errors.append(f"payload: missing {field}")
        
        # Tempo validation
        if "tempo" in payload:
            tempo = payload["tempo"]
            if not isinstance(tempo.get("value"), (int, float)) or tempo["value"] <= 0:
                errors.append("tempo.value must be positive number")
            if "confidence" in tempo and tempo["confidence"] is not None:
                if not isinstance(tempo["confidence"], (int, float)) or not (0 <= tempo["confidence"] <= 1):
                    errors.append("tempo.confidence must be in [0, 1] or null")
            if "confidenceSource" not in tempo:
                errors.append("tempo.confidenceSource required")
            if "method" not in tempo:
                errors.append("tempo.method required")
            if "stability" not in tempo:
                errors.append("tempo.stability required")
        
        # Beats validation
        if "beats" in payload and isinstance(payload["beats"], list):
            for i, beat in enumerate(payload["beats"]):
                if not isinstance(beat.get("t"), (int, float)) or beat["t"] < 0:
                    errors.append(f"beats[{i}].t must be >= 0")
                if "confidence" in beat and beat["confidence"] is not None:
                    if not isinstance(beat["confidence"], (int, float)) or not (0 <= beat["confidence"] <= 1):
                        errors.append(f"beats[{i}].confidence must be in [0, 1] or null")
        
        # Sections validation
        if "sections" in payload and isinstance(payload["sections"], list):
            for i, sec in enumerate(payload["sections"]):
                if not isinstance(sec.get("start"), (int, float)) or sec["start"] < 0:
                    errors.append(f"sections[{i}].start must be >= 0")
                if not isinstance(sec.get("end"), (int, float)) or sec["end"] <= sec["start"]:
                    errors.append(f"sections[{i}].end must be > start")
        
        # Onsets validation
        if "onsets" in payload and isinstance(payload["onsets"], list):
            for i, onset in enumerate(payload["onsets"]):
                if not isinstance(onset.get("t"), (int, float)) or onset["t"] < 0:
                    errors.append(f"onsets[{i}].t must be >= 0")
                if "strength" not in onset:
                    errors.append(f"onsets[{i}].strength required")
        
        # Musical key validation
        if "musicalKey" in payload:
            mk = payload["musicalKey"]
            if "key" not in mk:
                errors.append("musicalKey.key required")
            if "mode" not in mk:
                errors.append("musicalKey.mode required")
            if "confidence" in mk and mk["confidence"] is not None:
                if not isinstance(mk["confidence"], (int, float)) or not (0 <= mk["confidence"] <= 1):
                    errors.append("musicalKey.confidence must be in [0, 1] or null")
    
    # Payload SHA256
    payload_sha256 = analysis.get("payloadSha256")
    if not payload_sha256 or not payload_sha256.startswith("sha256:"):
        errors.append("Invalid payloadSha256")
    
    # Config
    if not analysis.get("config"):
        errors.append("Missing config")
    
    # Execution
    execution = analysis.get("execution")
    if not execution:
        errors.append("Missing execution")
    else:
        required_exec = ["analyzedAt", "host", "tool", "toolVersion", "pythonVersion"]
        for field in required_exec:
            if field not in execution:
                errors.append(f"execution: missing {field}")
    
    return {"valid": len(errors) == 0, "errors": errors}


def main():
    parser = argparse.ArgumentParser(description="VisualSkills Audio Analysis")
    parser.add_argument("--input", required=True, help="Path to MediaIndex JSON")
    parser.add_argument("--asset-id", required=True, help="Asset ID to analyze (e.g., src-01)")
    parser.add_argument("--output", help="Output path for AudioAnalysis JSON (required unless --dry-run)")
    parser.add_argument("--project-root", required=True, help="Project root directory")
    parser.add_argument("--config", help="Optional config JSON path")
    parser.add_argument("--dry-run", action="store_true", help="Validate only, no writes")
    
    args = parser.parse_args()
    
    # Validate --output is provided when not in dry-run mode
    if not args.dry_run and not args.output:
        parser.error("--output is required when not using --dry-run")
    
    config = None
    if args.config and os.path.exists(args.config):
        with open(args.config, "r") as f:
            config = json.load(f)
    
    try:
        if args.dry_run:
            # Just validate input exists
            with open(args.input, "r") as f:
                media_index = json.load(f)
            source = next((s for s in media_index.get("sources", []) if s.get("assetId") == args.asset_id), None)
            if not source:
                print(json.dumps({"error": f"Asset {args.asset_id} not found"}), file=sys.stderr)
                sys.exit(1)
            if not source.get("readable", False):
                print(json.dumps({"error": f"Asset {args.asset_id} not readable"}), file=sys.stderr)
                sys.exit(1)
            if not source.get("hasAudio", False):
                print(json.dumps({"error": f"Asset {args.asset_id} has no audio stream"}), file=sys.stderr)
                sys.exit(1)
            print(json.dumps({"success": True, "dryRun": True}))
        else:
            result = analyze_audio(args.input, args.asset_id, args.output, args.project_root, config)
            print(json.dumps({
                "success": True,
                "analysisId": result["analysisId"],
                "assetId": args.asset_id,
                "outputPath": args.output
            }))
    except Exception as e:
        print(json.dumps({"error": str(e)}), file=sys.stderr)
        sys.exit(1)


if __name__ == "__main__":
    main()