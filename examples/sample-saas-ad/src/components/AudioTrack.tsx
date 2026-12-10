import React from "react";
import { Audio, useCurrentFrame } from "remotion";
import musicBed from "../../public/audio/music-bed.wav";
import terminalError from "../../public/audio/terminal-error.wav";
import click from "../../public/audio/click.wav";
import hit from "../../public/audio/hit.wav";
import transition from "../../public/audio/transition.wav";
import keystroke from "../../public/audio/keystroke.wav";
import success from "../../public/audio/success.wav";
import counter from "../../public/audio/counter.wav";
import closing from "../../public/audio/closing.wav";

const audioMap: Record<string, string> = {
  "vsa-music-bed": musicBed,
  "vsa-terminal-error": terminalError,
  "vsa-click": click,
  "vsa-hit": hit,
  "vsa-transition": transition,
  "vsa-keystroke": keystroke,
  "vsa-success": success,
  "vsa-counter": counter,
  "vsa-closing": closing,
};

interface AudioTrackProps {
  cue: {
    type: "sfx" | "music";
    assetRef: string;
    startFrame?: number;
    endFrame?: number;
    anchorTime?: number;
    startTime?: number;
    endTime?: number;
    role?: string;
    scope?: "timeline" | "scene";
    sceneId?: string;
  };
  fps: number;
}

export const AudioTrack: React.FC<AudioTrackProps> = ({ cue, fps }) => {
  const frame = useCurrentFrame();

  const startFrame = cue.startFrame ?? (cue.startTime ? Math.round(cue.startTime * fps) : (cue.anchorTime ? Math.round(cue.anchorTime * fps) : 0));
  const endFrame = cue.endFrame ?? (cue.endTime ? Math.round(cue.endTime * fps) : (startFrame + Math.round(1 * fps)));

  const isPlaying = frame >= startFrame && frame < endFrame;

  if (!isPlaying) {
    return null;
  }

  const audioPath = audioMap[cue.assetRef];
  if (!audioPath) {
    console.warn(`Audio asset not found: ${cue.assetRef}`);
    return null;
  }

  return (
    <Audio
      src={audioPath}
      startFrom={0}
      endAt={endFrame - startFrame}
      playbackRate={1}
    />
  );
};