# Rendering — High-Spec and Low-Spec Plans

Simple guide. Pick ONE plan only: **High-Spec** OR **Low-Spec**. Do not run both.

Worked example used throughout: the Bugatti Tourbillon trailer v3 —
composition `BugattiTourbillonV3`, project folder `$HOME/remotion`,
final file `out/bugatti-tourbillon-v3-4k-remotion-mix.mp4`
(3840×2160, 120 seconds = 3600 frames at 30 fps). In your own project,
substitute your composition id, output paths, duration, and frame count
(frames = duration seconds × fps).

On a low-spec/WSL machine, first check memory: see
[`WSL-MORE-RAM.md`](WSL-MORE-RAM.md) — then come back here.

---

## FIRST — for every laptop

1. Close Remotion Studio first (press `Ctrl+C` where `npm run dev` is running).
   Studio + render together = laptop hangs.
2. Keep laptop plugged in power.
3. Run only commands from your plan below. Wait for finish. Do not press Ctrl+C in between.

---

## CONCURRENCY RULE — check `free -h` first

Concurrency = how many frames render at the same time. It applies to
`npx remotion render` only — the ffmpeg finishing steps use `-threads`
instead.

- **WSL RAM ~3.5 GB** (before `.wslconfig` applied): `--concurrency=1` ONLY.
  Concurrency 2 freezes/lags the laptop at this RAM level.
- **WSL RAM ~6 GB** (after `.wslconfig` + `wsl --shutdown` + reopen — see
  [`WSL-MORE-RAM.md`](WSL-MORE-RAM.md)): on an 8 GB laptop,
  `--concurrency=3` can be used for the Plan B 1080p render (`--scale=0.5`),
  with Studio closed. If any lag comes back, drop to 2 (proven safe) or 1.
- **Direct 4K render (Plan A, no `--scale`): keep `--concurrency=2` max** on
  an 8 GB laptop — 4K frames use roughly 4× the memory of 1080p frames, so
  3 is risky there even with 6 GB given to WSL.

Rule of thumb: check `free -h` first. ~3.5 GB → concurrency 1.
~6 GB → concurrency 3 for 1080p Plan B, 2 max for direct 4K. When in doubt, 1.

---

## PLAN A — HIGH-SPEC LAPTOP (true 4K render)

Use this only if your laptop has **16 GB RAM or more** (32 GB is best),
strong CPU/GPU, and good cooling. Direct 4K render, best quality.
Time: about 20–50 minutes depending on machine.

```bash
cd $HOME/remotion
npx remotion render <CompositionId> <output-4k.mp4> --concurrency=2 --timeout=180000
```

Concurrency guide (number of frames rendered at same time):
- 16 GB RAM: `--concurrency=2`
- 32 GB RAM or more: `--concurrency=4`

Finished looks like:
```
+  <output-4k.mp4>  XX MB
```

Then verify:
```bash
ffprobe -v error -show_entries stream=width,height,codec_name -show_entries format=duration,size -of default=noprint_wrappers=1 <output-4k.mp4>
```
Correct output: `width=3840`, `height=2160`, `duration=120.000000` (your duration)

---

## PLAN B — LOW-SPEC LAPTOP (recommended for 8 GB RAM laptops) ★

Use this for any **low-spec laptop with about 8 GB RAM**. Laptop-safe. Does not freeze.
Render in 1080p, then finish (upscale + loudness). Total time: about 5–15 minutes.

**Step 1 — Render video at 1080p (light for laptop):**
(`--scale=0.5` assumes your composition is defined at 3840×2160; adjust the scale to your composition's size.)
```bash
cd $HOME/remotion
npx remotion render <CompositionId> <output-1080p.mp4> --scale=0.5 --concurrency=3 --timeout=120000
```
Worked example: `npx remotion render BugattiTourbillonV3 out/bugatti-tourbillon-v3-1080p.mp4 --scale=0.5 --concurrency=3 --timeout=120000`
Important — concurrency depends on WSL RAM (`free -h` check first). After
giving WSL 6 GB via `.wslconfig`, Plan B can use `--concurrency=3`:
- WSL RAM ~3.5 GB (before .wslconfig applied): `--concurrency=1` ONLY.
  Concurrency 2 freezes/lags the laptop.
- WSL RAM ~6 GB (after .wslconfig + `wsl --shutdown` + reopen — see
  [`WSL-MORE-RAM.md`](WSL-MORE-RAM.md)): `--concurrency=3` can be used for
  the Plan B 1080p render above. Keep Studio closed; watch the first
  1–2 minutes — if any lag comes back, Ctrl+C immediately and drop to
  `--concurrency=2` (proven safe) or `1`.
- **Direct 4K (Plan A): keep `--concurrency=2` max on an 8 GB laptop** —
  4K frames use roughly 4× the memory of 1080p frames, so 3 is risky there
  even with 6 GB given to WSL. (Concurrency applies to `npx remotion
  render` only — the ffmpeg finishing steps below use `-threads` instead.)
- Rule of thumb: check `free -h` first. ~3.5 GB → concurrency 1.
  ~6 GB → concurrency 3 for 1080p Plan B, 2 max for direct 4K. When in
  doubt, 1.

**If still lagging — render in 2 parts (safest):**
```bash
cd $HOME/remotion
npx remotion render <CompositionId> out/part1.mp4 --scale=0.5 --concurrency=1 --timeout=120000 --frames=0-<halfFrames-1>
npx remotion render <CompositionId> out/part2.mp4 --scale=0.5 --concurrency=1 --timeout=120000 --frames=<halfFrames>-<lastFrame>
printf "file 'out/part1.mp4'\nfile 'out/part2.mp4'\n" > /tmp/parts.txt
ffmpeg -y -f concat -safe 0 -i /tmp/parts.txt -c copy <output-1080p.mp4>
# Worked example (120 s @ 30 fps = 3600 frames): part1 --frames=0-1799, part2 --frames=1800-3599.
```
Run part 1, wait full finish, take break, then part 2, then join command.
Wait for finish. You will see:
```
+  <output-1080p.mp4>  XX MB
```

**Step 2 — Make the 4K file (gentle on the laptop, threads limited to 4):**
```bash
nice -n 10 ffmpeg -y -i <output-1080p.mp4> -vf "scale=3840:2160:flags=lanczos" -c:v libx264 -crf 16 -preset medium -threads 4 -c:a copy <output-4k-mix.mp4>
```
(`nice -n 10` lowers ffmpeg's priority so the laptop stays responsive;
`-threads 4` caps its CPU use. `-y` safely overwrites a partial file from
an interrupted attempt.) Wait a few minutes for it to finish.
Worked example: `… -i out/bugatti-tourbillon-v3-1080p.mp4 … -c:a copy out/bugatti-tourbillon-v3-4k-remotion-mix.mp4`

**Step 3 — Fix sound loudness (one command):**
```bash
ffmpeg -y -i <output-4k-mix.mp4> -map 0:v -map 0:a -af "loudnorm=I=-14:TP=-1.5:LRA=11" -ar 48000 -c:v copy -c:a aac -b:a 192k <output-4k.mp4>
```
This normalises integrated loudness to **-14 LUFS** (true-peak ceiling
-1.5 dBTP, loudness-range target 11 LU — match these to your delivery
profile) while copying the video stream untouched. Worked example output:
`out/bugatti-tourbillon-v3-4k.mp4`.

**Step 4 — Verify the final file (dimensions/duration, then loudness):**
```bash
ffprobe -v error -show_entries stream=width,height,codec_name -show_entries format=duration,size -of default=noprint_wrappers=1 <output-4k.mp4>
ffmpeg -i <output-4k.mp4> -map 0:a -af loudnorm=print_format=json -f null /dev/null 2>&1 | grep -E '"input_(i|tp|lra)"'
```
Expected: `width=3840`, `height=2160`, `duration=120.000000` (your duration),
loudness about **-14.x LUFS**, true peak **-1.x dBTP or lower**.

**Why quality is okay:** when your source footage is 1080p, a direct 4K
render adds no new detail either — upscaling after a light 1080p render
looks the same at viewing distance. (Worked example: the trailer's car
clips are 1080p, except one CGI clip.)

---

## AFTER RENDER — tell assistant

Send this message:
```
done
```
Paste also the Step 4 verification output above (ffprobe + loudness lines).

Assistant will then do the remaining **light** checks from here (no heavy
render needed from you): frame checking, full quality check (QA), and
final master delivery. Note: if Step 1's 1080p render already finished,
do **not** re-run it just to try a different concurrency — continue with
Step 2 (upscale) above.

---

## TROUBLESHOOTING (simple)

- **Laptop freezes / hangs:** stop. Close Studio. Use PLAN B only.
  Do not try Plan A again on 8 GB RAM.
- **Error lines in terminal:** copy last 10–15 lines and send to assistant.
- **"Rendered X/<totalFrames>" stops moving long time:** wait 2–3 minutes first.
  If still stuck, Ctrl+C, close Studio, use PLAN B.
- **File already exists:** commands above overwrite safely (`ffmpeg -y`, Remotion overwrites).

---

## QUICK CHOICE

| Your laptop | Use plan | Time |
|---|---|---|
| Low-spec laptop, ~8 GB RAM, WSL ~3.5 GB | **PLAN B**, concurrency 1 | ~5–15 min |
| Low-spec laptop, ~8 GB RAM, WSL ~6 GB (after .wslconfig) | **PLAN B**, concurrency 3 (1080p) / 2 max (direct 4K) | ~5–15 min |
| 16 GB RAM strong laptop | Plan A, concurrency 2 | ~30–50 min |
| 32 GB RAM powerful laptop | Plan A, concurrency 4 | ~20–30 min |

Worked example: Bugatti Tourbillon trailer v3 (120 sec, 3840×2160, billboard).
