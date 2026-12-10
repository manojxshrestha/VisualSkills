import React from "react";
import { interpolate, useCurrentFrame } from "remotion";

interface CaptionProps {
  caption: {
    startFrame: number;
    endFrame: number;
    text: string;
    intentional?: boolean;
  };
  width: number;
  height: number;
  fps: number;
}

export const Caption: React.FC<CaptionProps> = ({ caption, width, height, fps }) => {
  const frame = useCurrentFrame();
  
  // Fade in/out animation - adjust based on caption duration
  const captionDurationFrames = caption.endFrame - caption.startFrame;
  const maxFadeFrames = Math.max(1, Math.floor(captionDurationFrames / 2) - 1);
  const fadeInFrames = Math.min(15, maxFadeFrames); // 0.5s at 30fps, but not more than half duration
  const fadeOutFrames = Math.min(15, maxFadeFrames);
  
  const fadeInEnd = caption.startFrame + fadeInFrames;
  const fadeOutStart = caption.endFrame - fadeOutFrames;
  
  // Ensure strictly increasing input range
  const inputRange = [
    caption.startFrame,
    fadeInEnd,
    Math.max(fadeOutStart, fadeInEnd + 1),
    caption.endFrame
  ];
  
  const opacity = interpolate(
    frame,
    inputRange,
    [0, 1, 1, 0],
    { extrapolateLeft: "clamp", extrapolateRight: "clamp" }
  );

  // Position: bottom third for 16:9, bottom for 9:16
  const isVertical = height > width;
  const bottom = isVertical ? height * 0.15 : height * 0.2;
  const maxWidth = width * 0.9;

  return (
    <div
      style={{
        position: "absolute",
        bottom,
        left: "50%",
        transform: "translateX(-50%)",
        maxWidth,
        textAlign: "center",
        zIndex: 100,
        opacity,
        pointerEvents: "none",
      }}
    >
      <div
        style={{
          background: "rgba(0, 0, 0, 0.8)",
          backdropFilter: "blur(4px)",
          padding: "16px 32px",
          borderRadius: 12,
          fontSize: isVertical ? 32 : 28,
          fontWeight: 500,
          color: "#f0f6fc",
          lineHeight: 1.3,
          fontFamily: "system-ui",
          textShadow: "0 2px 8px rgba(0,0,0,0.5)",
          boxShadow: "0 4px 24px rgba(0,0,0,0.3)",
        }}
      >
        {caption.text}
      </div>
    </div>
  );
};