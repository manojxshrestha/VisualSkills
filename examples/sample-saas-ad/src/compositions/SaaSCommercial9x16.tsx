import { Composition, interpolate } from "remotion";
import React from "react";
import { Scene } from "../components/Scene";
import { Caption } from "../components/Caption";
import { AudioTrack } from "../components/AudioTrack";
import { storyboard } from "../storyboard";
import * as timing from "../utils/timing";

const DURATION = 30;
const FPS = 30;
const WIDTH = 1080;
const HEIGHT = 1920;

// Convert storyboard to absolute timing for Remotion
const scenesWithTiming = storyboard.scenes.map(scene => {
  const sceneRange = timing.sceneAbsoluteRange(scene, DURATION);
  const shotsWithTiming = scene.shots.map(shot => {
    const shotRange = timing.shotAbsoluteRange(shot, scene, DURATION);
    const captionsWithTiming = (shot.captions || []).map(caption => ({
      ...caption,
      startFrame: Math.round(caption.startOffset * FPS),
      endFrame: Math.round(caption.endOffset * FPS)
    }));
    const audioCuesWithTiming = (shot.audioCues || []).map(cue => ({
      ...cue,
      startFrame: Math.round((cue.anchorTime || cue.startTime || 0) * FPS),
      endFrame: cue.endTime ? Math.round(cue.endTime * FPS) : undefined
    }));
    return { ...shot, ...shotRange, captions: captionsWithTiming, audioCues: audioCuesWithTiming };
  });
  return { ...scene, ...sceneRange, shots: shotsWithTiming };
});

// Flatten all audio cues for global audio track rendering
const allAudioCues = scenesWithTiming.flatMap(scene =>
  scene.shots.flatMap(shot => shot.audioCues || [])
);

export const SaaSCommercial9x16: React.FC = () => {
  return (
    <>
      {/* Visual scenes */}
      {scenesWithTiming.map((scene) => (
        <Scene
          key={scene.sceneId}
          scene={scene}
          width={WIDTH}
          height={HEIGHT}
          fps={FPS}
        />
      ))}
      {/* Audio tracks - rendered globally so they play across scene boundaries */}
      {allAudioCues.map((cue, index) => (
        <AudioTrack
          key={`${cue.assetRef}-${index}`}
          cue={cue}
          fps={FPS}
        />
      ))}
    </>
  );
};

export const RemotionComposition = () => (
  <Composition
    id="SaaSCommercial9x16"
    component={SaaSCommercial9x16}
    durationInFrames={DURATION * FPS}
    fps={FPS}
    width={WIDTH}
    height={HEIGHT}
    defaultProps={{}}
  />
);