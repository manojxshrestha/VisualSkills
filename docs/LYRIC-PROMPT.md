# Lyric Prompt: Timestamped Vocal Transcription

Use this prompt with a YouTube AI assistant that can analyze a song video.
Paste the prompt, attach/link the song video, and ask it to analyze that video.
The returned timestamped entries can then be converted into the timed lines
used by the lyric coding video composition.

## Prompt

```text
Analyze the song video for a music synchronization project.

I need two things:
1. The sung vocal content, transcribed as accurately as possible.
2. Timestamp information showing when each vocal phrase starts and ends.

Go through the entire video chronologically, from the first second to the final second.

For each clearly audible vocal phrase:
- Transcribe the words you can hear.
- Preserve the original language and wording.
- Record the start and end timestamps.
- Include repeated phrases every time they occur.
- Do not skip verses, choruses, bridges, or the outro.
- Include distinguishable background vocals.
- Mark unclear words as [UNCERTAIN].
- Do not invent missing words or timestamps.

Use this format:

[00:17.30 - 00:18.10] Listen
[00:18.20 - 00:21.70] Seeing you got ritualistic
[00:21.80 - 00:26.20] Cleansin' my soul of addiction for now

Also identify instrumental sections separately:

[00:00.00 - 00:17.00] INSTRUMENTAL

IMPORTANT:
- Do not provide only a song structure or section labels.
- Do not replace actual lyrics with descriptions such as "Vocal Phrase 1".
- Actual audible words are essential.
- Preserve every repeated lyric.
- Do not stop before the end of the video.

Return only timestamped entries, with no introduction or explanation.

If you cannot access the audible vocal content, clearly state that limitation instead of fabricating lyrics.
```

## How to use the result

1. **Save the YouTube AI output as `lyric-timestamps.txt`** in your Remotion
   project root (for example `~/remotion/lyric-timestamps.txt`). Copy the
   timestamped entries you got from YouTube AI into that file — timestamped
   entries only, no introduction or explanation. The video-making prompt
   below reads this file directly, so you do not need to paste the entries
   into the prompt yourself. Add `lyric-timestamps.txt` (and
   `src/lyricLines.json`) to your project's `.gitignore` — keep your
   personal lyric timing files local.
2. Check a few entries against the actual song audio — AI transcription can
   mishear words and timestamps can drift.
3. Give the prompt below to your agent in the Remotion project. It converts
   each `[mm:ss.xx - mm:ss.xx] line` entry into a timed lyric line with its
   start time for the lyric coding video composition, skipping
   `INSTRUMENTAL` entries.

## Prompt: make the lyric coding video from lyric-timestamps.txt

Replace `song-name.mp3` with your song file, and adjust the duration and
frame numbers to match your MP3 and your `lyric-timestamps.txt` entries.

```text
Use the VisualSkills skill to make a VSCode-style lyric coding video (genre film/music-video) in ~/remotion for ~/remotion/audio-library/song-name.mp3.

Verify first: src/LyricCode.tsx compositions LyricCode9x16 + LyricCode16x9 registered in src/Root.tsx (keep the auto-scroll fix), and public/audio/lyric-song.mp3 is the project copy of that MP3 (ffprobe duration ≈239.904s).

1. Run `genre resolve` (film/music-video), then follow the VisualSkills workflow (genre -> editorial create -> qa run). If editorial/QA reports a shot-coverage mismatch for this code-UI composition, record it honestly — do not invent shots.
2. First run: cat ~/remotion/lyric-timestamps.txt — show me its full contents so I can see exactly what you'll use. That file contains the exact 39-entry timestamp block for this song. Use every entry from it as-is. Convert it to src/lyricLines.json as [{start: <seconds>, segments: [[text, hexColor], ...]}]: use each entry's start time (mm:ss.xx → seconds), skip INSTRUMENTAL entries, keep the words and every repeat exactly as in that file, split into VS Code-colored segments, lines ≤55 chars. Do not invent or paraphrase lines.
3. Render 30s previews in both aspects with --props='{"audioSrc":"lyric-song","durationSeconds":239.9}' --frames=0-899 --concurrency=2 (src/index.ts, outputs out/preview-9x16.mp4 and out/preview-16x9.mp4), plus check stills around frames 2000, 4600, 6500 in both aspects. Show me the frames/stills and stop for my approval.
4. After approval, render the full song in both aspects (confirm ≈7,197 frames) to out/lyric-full-9x16.mp4 and out/lyric-full-16x9.mp4, run `inspect run` and final `qa run`, and report paths and sizes.
```

## Approval prompt (send after previews look good)

When the previews and stills look clean and the agent stops for approval,
send this reply to continue to the full renders:

```text
Approved — previews and stills look good. Render the full song in both aspects now (confirm 7,197 frames) to out/lyric-full-9x16.mp4 and out/lyric-full-16x9.mp4, then run inspect run + final qa run and report final paths and sizes. Keep the editorial shot-coverage mismatch recorded honestly as-is, and accept the no-highlight tail after the last lyric line as-is from lyric-timestamps.txt — don't invent or change lines.
```
