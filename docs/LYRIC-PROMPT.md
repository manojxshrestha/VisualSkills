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

1. Save the AI output as a text file (timestamped entries only).
2. Check a few entries against the actual song audio — AI transcription can
   mishear words and timestamps can drift.
3. Convert each `[mm:ss.xx - mm:ss.xx] line` entry into a timed lyric line
   with its start time for the lyric coding video composition, skipping
   `INSTRUMENTAL` entries.
