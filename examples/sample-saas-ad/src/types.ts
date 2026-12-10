export interface Storyboard {
  schemaVersion: string;
  videoType: string;
  industry: string;
  durationSeconds: number;
  aspectRatios: string[];
  scenes: Scene[];
}

export interface Scene {
  sceneId: string;
  purpose: string;
  startPercent: number;
  endPercent: number;
  shots: Shot[];
}

export interface Shot {
  shotId: string;
  purpose: string;
  startPercent: number;
  endPercent: number;
  intentional: boolean;
  visualDescription: string;
  audioCues: AudioCue[];
  captions: Caption[];
}

export interface AudioCue {
  type: "sfx" | "music";
  role?: string;
  anchorTime?: number;
  startTime?: number;
  endTime?: number;
  assetRef: string;
  scope?: "timeline" | "scene";
  sceneId?: string;
  crossfade?: boolean;
}

export interface Caption {
  startOffset: number;
  endOffset: number;
  text: string;
  intentional?: boolean;
}
