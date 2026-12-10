# How to create .wslconfig manually — and why we did it

## When you need this — and when you don't (read first)

- **Low-spec laptop (e.g. ~8 GB RAM):** consider this fix. By default WSL
  may use only about half your RAM (e.g. `free -h` showing `Mem: 3.5Gi` on
  an 8 GB machine), because Windows, OpenCode, and Remotion Studio also need
  memory. Video rendering (Remotion + ffmpeg) then has too little free RAM
  (~2 GB) and the machine can lag, freeze, or restart mid-render. Telling
  WSL to use more RAM (below: `memory=6GB`, leaving ~2 GB for Windows)
  makes renders stable.
- **High-spec machine (16 GB RAM or more):** you don't need this. WSL's
  default allocation is already sufficient for rendering; leave the
  defaults alone.
- **Not using WSL at all** (native Linux/macOS): this page doesn't apply
  to you.

After applying the fix: run `wsl --shutdown` from the Windows side, reopen
your WSL terminal, and check `free -h` — `Mem` should show about **5.8Gi**
(for `memory=6GB`). With the extra RAM, the low-spec render plan
(Plan B in [`RENDERING.md`](RENDERING.md)) runs safely without freezing.

> This file can also be created from inside WSL at
> `C:\Users\<your-username>\.wslconfig` (mounted at `/mnt/c/Users/<your-username>/`)
> — see the reference section at the end. This guide exists so you can redo
> it manually anytime (new machine, deleted file, etc.).

---

## METHOD 1 — PowerShell (easiest, 1 command)

1. Press `Windows key`, type `PowerShell`, press Enter.
2. Paste this, press Enter:
```powershell
Set-Content -Path "$env:USERPROFILE\.wslconfig" -Value "[wsl2]`nmemory=6GB"
```
3. Check it worked:
```powershell
Get-Content "$env:USERPROFILE\.wslconfig"
```
Correct output:
```
[wsl2]
memory=6GB
```

## METHOD 2 — Notepad (no command)

1. Press `Windows key`, type `Notepad`, press Enter.
2. Type exactly these 2 lines:
```
[wsl2]
memory=6GB
```
3. Click **File → Save As**.
4. Folder: `This PC → C: → Users → <your-username>`
5. **Important:** “Save as type” at bottom → select **All Files (*.*)**
6. File name: type exactly `.wslconfig` (dot first, nothing after it)
7. Click **Save**. If a warning popup comes, click **Yes**.

⚠️ Common mistake: file becomes `.wslconfig.txt` — that is **wrong**, WSL ignores it.
Check: File Explorer → **View → Show → File name extensions** ON,
then confirm name is exactly `.wslconfig` with no `.txt`.

---

## AFTER creating the file (both methods)

1. In **PowerShell / Windows Terminal** (Windows side, not Ubuntu), run:
```powershell
wsl --shutdown
```
2. Wait ~10 seconds. This closes the WSL session (normal — files are safe).
3. Open Ubuntu/WSL terminal again.
4. Check new memory:
```bash
free -h
```
`Mem` should show about **5.8Gi** (before: 3.5Gi).

If still 3.5Gi: file name/location is wrong (see `.txt` warning above),
or an old `.wslconfig` exists in the wrong user folder. Fix and repeat step 1.

---

## HOW the assistant created it from inside WSL (for reference)

- WSL maps the Windows C: drive at `/mnt/c`, so `C:\Users\<your-username>\` is
  `/mnt/c/Users/<your-username>/` inside Linux.
- Assistant listed `/mnt/c/Users/` → found `<your-username>`, confirmed no `.wslconfig`
  existed, then wrote `/mnt/c/Users/<your-username>/.wslconfig` with the 2 lines above,
  and verified with `ls`/`cat`. Only the `wsl --shutdown` step must be done
  from the Windows side.
