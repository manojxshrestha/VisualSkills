import React from "react";
import { AbsoluteFill } from "remotion";
import { Caption } from "./Caption";
import { AudioTrack } from "./AudioTrack";

interface SceneProps {
  scene: any;
  width: number;
  height: number;
  fps: number;
}

export const Scene: React.FC<SceneProps> = ({ scene, width, height, fps }) => {
  const { start, end, duration } = scene;
  const startFrame = Math.round(start * fps);
  const endFrame = Math.round(end * fps);

  return (
    <>
      {scene.shots.map((shot) => {
        const shotStartFrame = Math.round(shot.start * fps);
        const shotEndFrame = Math.round(shot.end * fps);
        const shotDurationFrames = shotEndFrame - shotStartFrame;

        // Only render this shot during its time window
        if (shotEndFrame <= startFrame || shotStartFrame >= endFrame) {
          return null;
        }

        return (
          <React.Fragment key={shot.shotId}>
            {/* Shot background/visual */}
            <AbsoluteFill
              style={{
                position: "absolute",
                left: 0,
                top: 0,
                width: "100%",
                height: "100%",
                backgroundColor: "#1a1a2e",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                color: "#f0f6fc",
                fontFamily: "system-ui",
                fontSize: 24,
                opacity: shotStartFrame <= startFrame && shotEndFrame >= endFrame ? 1 : 0,
                transition: "opacity 0.2s",
              }}
            >
              <div style={{ textAlign: "center", padding: 40 }}>
                <div style={{ fontWeight: 600, fontSize: 32, marginBottom: 16 }}>
                  {shot.visualDescription}
                </div>
                <div style={{ fontSize: 16, color: "#8b949e" }}>
                  {shot.shotId} • {shot.purpose}
                </div>
              </div>
            </AbsoluteFill>

            {/* Captions */}
            {shot.captions?.map((caption) => (
              <Caption
                key={`${shot.shotId}-${caption.startFrame}`}
                caption={caption}
                width={width}
                height={height}
                fps={fps}
              />
            ))}

            {/* Audio tracks */}
            {shot.audioCues?.map((cue) => (
              <AudioTrack
                key={`${shot.shotId}-${cue.assetRef}`}
                cue={cue}
                fps={fps}
              />
            ))}
          </React.Fragment>
        );
      })}
    </>
  );
};