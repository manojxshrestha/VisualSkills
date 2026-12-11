import React from "react";
import {
  AbsoluteFill,
  Audio,
  Composition,
  interpolate,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import lyricLinesData from "./lyricLines.json";
import songAudio from "../../public/audio/lyric-song.mp3";

/**
 * VSCode-style lyric video (Phase 6/8 test composition).
 *
 * Lyrics are data-driven: src/compositions/lyricLines.json is an array of
 * timed lines [{start: <seconds>, segments: [[text, color], ...]}].
 * Replace that file with your song's timed lines (segment colors are
 * VSCode palette hex values; start is when the line begins typing).
 * Lines type in character-by-character inside their timing window and the
 * active line is highlighted karaoke-style.
 *
 * Props (set via --props at render time):
 * - audioSrc: ANY of —
 *     "audio/<file>.mp3"  any real file copied into public/audio/
 *                         (e.g. cp ~/remotion/audio-library/song.mp3 public/audio/mysong.mp3
 *                          then --props '{"audioSrc":"audio/mysong.mp3","durationSeconds":239.9}')
 *     "lyric-song"        the imported public/audio/lyric-song.mp3 slot
 *                         (symlink that name to your song; imports follow it)
 *     "https://…"         a hosted URL
 *   file:// URLs are rejected by the Remotion renderer, and symlinks are
 *   not followed by staticFile's bundle copy — use a real copy (or hardlink)
 *   under public/audio/. That folder is gitignored, so user audio is
 *   never committed. Different songs per render = different file each time.
 * - durationSeconds: total duration (defaults to the short test clip).
 */

type Segment = [string, string];
type LyricLine = { start: number; segments: Segment[] };

export type LyricCodeProps = {
  audioSrc?: string;
  durationSeconds?: number;
  lines?: LyricLine[];
  title?: string;
};

const DEFAULT_LINES = lyricLinesData as LyricLine[];

const TypedLine: React.FC<{
  segments: Segment[];
  startFrame: number;
  endFrame: number;
  fontSize: number;
}> = ({ segments, startFrame, endFrame, fontSize }) => {
  const frame = useCurrentFrame();
  const totalChars = segments.reduce((n, [t]) => n + t.length, 0);
  const typeWindow = Math.max(1, Math.min(endFrame - startFrame, Math.round(2.2 * 30)));
  const shown = Math.max(
    0,
    Math.min(totalChars, Math.floor(((frame - startFrame) / typeWindow) * totalChars)),
  );
  const started = frame >= startFrame;
  const active = started && frame < endFrame;
  let remaining = shown;
  return (
    <div
      style={{
        backgroundColor: active ? "rgba(255,255,255,0.07)" : "transparent",
        borderLeft: active ? "3px solid #007acc" : "3px solid transparent",
        paddingLeft: 10,
        whiteSpace: "pre",
        minHeight: Math.round(fontSize * 1.9),
        fontSize,
      }}
    >
      {started &&
        segments.map(([text, color], i) => {
          if (remaining <= 0) return null;
          const slice = text.slice(0, remaining);
          remaining -= text.length;
          return (
            <span key={i} style={{ color }}>
              {slice}
            </span>
          );
        })}
      {active && frame % 30 < 15 ? <span style={{ color: "#d4d4d4" }}>▌</span> : null}
    </div>
  );
};

const LyricCodeScene: React.FC<LyricCodeProps> = ({ audioSrc, lines, title }) => {
  const frame = useCurrentFrame();
  const { fps, width, height } = useVideoConfig();
  const fadeIn = interpolate(frame, [0, 12], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const lyricLines: LyricLine[] = lines && lines.length ? lines : DEFAULT_LINES;
  const wide = width >= 900;
  const sidebarWidth = wide ? 220 : Math.round(width * 0.155);
  const gutterWidth = wide ? 56 : 42;
  const editorPadding = wide ? 36 : 24;
  const maxChars = Math.max(...lyricLines.map((l) => l.segments.reduce((n, [t]) => n + t.length, 0)), 10);
  const availWidth = width - sidebarWidth - gutterWidth - editorPadding * 2 - 16;
  // Monospace advance ≈ 0.6 × fontSize; auto-fit so the longest line never clips.
  const fontSize = Math.max(12, Math.min(wide ? 34 : 30, Math.floor(availWidth / (maxChars * 0.62))));

  const lineWindow = (i: number) => {
    const startFrame = Math.round(lyricLines[i].start * fps);
    const endFrame =
      i + 1 < lyricLines.length
        ? Math.round(lyricLines[i + 1].start * fps)
        : startFrame + Math.round(3 * fps);
    return { startFrame, endFrame };
  };
  const currentLineIdx = lyricLines.reduce((acc, l, i) => {
    return frame >= Math.round(l.start * fps) ? i : acc;
  }, 0);
  const currentCol = (() => {
    const { startFrame, endFrame } = lineWindow(currentLineIdx);
    const total = lyricLines[currentLineIdx].segments.reduce((n, [t]) => n + t.length, 0);
    const typeWindow = Math.max(1, Math.min(endFrame - startFrame, Math.round(2.2 * fps)));
    return 1 + Math.floor(Math.max(0, Math.min(total, ((frame - startFrame) / typeWindow) * total)));
  })();

  return (
    <AbsoluteFill
      style={{
        backgroundColor: "#111111",
        fontFamily: "ui-monospace, Menlo, Consolas, monospace",
        opacity: fadeIn,
      }}
    >
      {audioSrc ? (
        <Audio
          src={
            audioSrc.startsWith("http://") || audioSrc.startsWith("https://")
              ? audioSrc
              : audioSrc.startsWith("audio/")
                ? staticFile(audioSrc)
                : songAudio
          }
        />
      ) : null}

      {/* VSCode title bar */}
      <div style={{ height: wide ? 56 : 44, backgroundColor: "#323233", display: "flex", alignItems: "center", padding: "0 16px", gap: 8 }}>
        <div style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: "#ff5f57" }} />
        <div style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: "#febc2e" }} />
        <div style={{ width: 12, height: 12, borderRadius: 6, backgroundColor: "#28c840" }} />
        <div style={{ marginLeft: 12, color: "#cccccc", fontSize: wide ? 19 : 15 }}>{title ?? "lyrics.js — VisualSkills"}</div>
      </div>

      <div style={{ display: "flex", flex: 1, minHeight: 0 }}>
        {/* Activity bar (VSCode far-left icon rail, inline SVG glyphs) */}
        <div style={{ width: wide ? 52 : 40, backgroundColor: "#333333", display: "flex", flexDirection: "column", alignItems: "center", paddingTop: 10, gap: wide ? 22 : 16, flexShrink: 0 }}>
          {[
            "M6 3h9l4 4v14H6z M15 3v4h4", // files (active)
            "M10.5 4a6.5 6.5 0 1 0 0 13 6.5 6.5 0 0 0 0-13z M15.5 15.5 21 21", // search
            "M7 4v6a4 4 0 0 0 4 4h6 M7 4a2 2 0 1 1 .001 0 M17 14a2 2 0 1 1 .001 0 M7 10a2 2 0 1 1 .001 0", // source control approx
            "M4 4h7v7H4z M13 4h7v7h-7z M4 13h7v7H4z M13 13h7v7h-7z", // extensions (blocks)
          ].map((d, i) => (
            <svg key={i} width={wide ? 26 : 22} height={wide ? 26 : 22} viewBox="0 0 24 24" fill="none" stroke={i === 0 ? "#ffffff" : "#858585"} strokeWidth="1.6" style={i === 0 ? { borderLeft: "2px solid #ffffff", paddingLeft: 2 } : undefined}>
              <path d={d} strokeLinejoin="round" strokeLinecap="round" />
            </svg>
          ))}
          <div style={{ marginTop: "auto", marginBottom: 12 }}>
            <svg width={wide ? 26 : 22} height={wide ? 26 : 22} viewBox="0 0 24 24" fill="none" stroke="#858585" strokeWidth="1.6" strokeLinecap="round">
              <circle cx="12" cy="12" r="3.2" />
              <path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.5 4.5l2 2M17.5 17.5l2 2M19.5 4.5l-2 2M6.5 17.5l-2 2" />
            </svg>
          </div>
        </div>

        {/* Sidebar */}
        <div style={{ width: sidebarWidth, backgroundColor: "#252526", padding: "12px 8px", fontSize: wide ? 16 : 12, color: "#8b8b8b", flexShrink: 0 }}>
          <div style={{ color: "#cccccc", letterSpacing: 1, fontSize: wide ? 13 : 11, marginBottom: 8 }}>EXPLORER</div>
          {[
            ["JS", "#e8d44d", "#111111", "lyrics.js", true],
            ["PY", "#4b8bbe", "#ffffff", "main.py", false],
            ["MD", "#519aba", "#ffffff", "README.md", false],
            ["{}", "#cbcb41", "#111111", "package.json", false],
          ].map(([badge, bg, fg, label, active]) => (
            <div key={label as string} style={{ display: "flex", alignItems: "center", gap: 6, color: active ? "#e8e8e8" : "#8b8b8b", backgroundColor: active ? "#37373d" : "transparent", borderRadius: 4, padding: "3px 6px" }}>
              <span style={{ backgroundColor: bg as string, color: fg as string, fontSize: wide ? 10 : 8.5, fontWeight: 700, borderRadius: 3, padding: "1px 4px", lineHeight: 1.3 }}>{badge}</span>
              <span>{label}</span>
            </div>
          ))}
        </div>

        {/* Editor */}
        <div style={{ flex: 1, display: "flex", flexDirection: "column", minWidth: 0 }}>
          <div style={{ height: wide ? 48 : 40, backgroundColor: "#252526", display: "flex", alignItems: "flex-end", padding: "0 8px" }}>
            <div style={{ backgroundColor: "#1e1e1e", color: "#fff", fontSize: wide ? 17 : 14, padding: "8px 16px", borderTopLeftRadius: 6, borderTopRightRadius: 6 }}>
              lyrics.js ×
            </div>
          </div>
          {/* Breadcrumbs */}
          <div style={{ height: wide ? 34 : 28, backgroundColor: "#1e1e1e", color: "#a0a0a0", display: "flex", alignItems: "center", padding: "0 16px", fontSize: wide ? 14 : 12, gap: 6, flexShrink: 0 }}>
            <span>src</span><span>›</span><span style={{ color: "#cccccc" }}>lyrics.js</span><span>›</span><span>♪ chorus</span>
          </div>
          <div
            style={{
              flex: 1,
              backgroundColor: "#1e1e1e",
              padding: `${wide ? 40 : 26}px ${editorPadding}px`,
              lineHeight: 1.9,
              color: "#d4d4d4",
              overflow: "hidden",
              position: "relative",
            }}
          >
            {lyricLines.map((line, i) => {
              const { startFrame, endFrame } = lineWindow(i);
              const rawFirst = line.segments[0]?.[0] ?? "";
              const indentLevels = Math.floor((rawFirst.match(/^ */)?.[0].length ?? 0) / 2);
              return (
                <div key={i} style={{ display: "flex", position: "relative" }}>
                  {Array.from({ length: indentLevels }).map((_, lvl) => (
                    <div key={lvl} style={{ position: "absolute", left: lvl * 16 + 6, top: 0, bottom: 0, width: 1, backgroundColor: "rgba(255,255,255,0.09)" }} />
                  ))}
                  <div style={{ width: gutterWidth - 14, color: "#858585", textAlign: "right", paddingRight: 14, flexShrink: 0, fontSize }}>{i + 1}</div>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <TypedLine segments={line.segments} startFrame={startFrame} endFrame={endFrame} fontSize={fontSize} />
                  </div>
                </div>
              );
            })}
            <div style={{ display: "flex", marginTop: 6 }}>
              <div style={{ width: gutterWidth - 14, color: "#858585", textAlign: "right", paddingRight: 14, flexShrink: 0, fontSize }}>{lyricLines.length + 1}</div>
              <div style={{ fontSize }}>{frame % fps < fps / 2 ? "▌" : ""}</div>
            </div>
            {/* Minimap: proportional line bars = real VSCode overview ruler */}
            <div style={{ position: "absolute", right: 6, top: 10, bottom: 10, width: wide ? 58 : 34, opacity: 0.55 }}>
              <div style={{ position: "absolute", left: 0, right: 0, top: 0, height: "34%", border: "1px solid rgba(255,255,255,0.22)", borderRadius: 3 }} />
              {lyricLines.map((l, i) => {
                const chars = l.segments.reduce((n, [tx]) => n + tx.length, 0);
                const wPct = Math.max(18, Math.min(100, (chars / maxChars) * 100));
                const domColor = l.segments.find(([, c]) => c !== "#6a9955")?.[1] ?? "#858585";
                return <div key={i} style={{ height: 3, marginTop: 5, marginLeft: 4, width: `${wPct}%`, backgroundColor: domColor, borderRadius: 2 }} />;
              })}
            </div>
          </div>

          {/* Terminal panel (appears as lines complete, like a live session) */}
          <div style={{ height: wide ? 168 : 128, backgroundColor: "#181818", borderTop: "1px solid #2b2b2b", flexShrink: 0, display: "flex", flexDirection: "column" }}>
            <div style={{ display: "flex", gap: 18, padding: "8px 16px", fontSize: wide ? 14 : 12, color: "#8b8b8b", borderBottom: "1px solid #2b2b2b" }}>
              <span>PROBLEMS</span><span>OUTPUT</span><span>DEBUG CONSOLE</span>
              <span style={{ color: "#e8e8e8", borderBottom: "1px solid #007acc", paddingBottom: 4 }}>TERMINAL</span>
            </div>
            <div style={{ padding: "10px 16px", fontSize: wide ? 16 : 13, lineHeight: 1.7, color: "#cccccc", overflow: "hidden" }}>
              {lyricLines.length > 1 && frame >= Math.round((lyricLines[1].start + 2.2) * fps) ? (
                <div><span style={{ color: "#858585" }}>$</span> node lyrics.js</div>
              ) : null}
              {lyricLines.length > 2 && frame >= Math.round((lyricLines[2].start + 2.2) * fps) ? (
                <div style={{ color: "#4ec9b0" }}>▶ now playing: forever (in memory)</div>
              ) : null}
              {lyricLines.length > 3 && frame >= Math.round((lyricLines[3].start + 2.2) * fps) ? (
                <div><span style={{ color: "#4ec9b0" }}>✓ done</span><span style={{ color: "#858585" }}> — no rollback</span></div>
              ) : null}
              <div><span style={{ color: "#858585" }}>$</span> {frame % (fps * 2) < fps ? "▌" : ""}</div>
            </div>
          </div>
        </div>
      </div>

      {/* Status bar */}
      <div style={{ height: wide ? 42 : 34, backgroundColor: "#007acc", color: "#ffffff", display: "flex", alignItems: "center", padding: "0 12px", fontSize: wide ? 16 : 13, gap: 16 }}>
        <span>⑂ main*</span>
        <span>⊘ 0 ⚠ 0</span>
        <span style={{ marginLeft: "auto" }}>Ln {currentLineIdx + 1}, Col {currentCol}</span>
        <span>JavaScript</span>
        <span>UTF-8</span>
      </div>
    </AbsoluteFill>
  );
};

const DEFAULT_PROPS: LyricCodeProps = {
  durationSeconds: 8,
  lines: DEFAULT_LINES,
  title: "lyrics.js — VisualSkills"
};

export const LyricCode9x16Comp: React.FC = () => {
  return (
    <Composition
      id="LyricCode9x16"
      component={LyricCodeScene}
      durationInFrames={240}
      fps={30}
      width={1080}
      height={1920}
      defaultProps={DEFAULT_PROPS}
      calculateMetadata={({ props }) => ({
        durationInFrames: Math.round((props.durationSeconds ?? 8) * 30),
      })}
    />
  );
};

export const LyricCode16x9Comp: React.FC = () => {
  return (
    <Composition
      id="LyricCode16x9"
      component={LyricCodeScene}
      durationInFrames={240}
      fps={30}
      width={1920}
      height={1080}
      defaultProps={DEFAULT_PROPS}
      calculateMetadata={({ props }) => ({
        durationInFrames: Math.round((props.durationSeconds ?? 8) * 30),
      })}
    />
  );
};
