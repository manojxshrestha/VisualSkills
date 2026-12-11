#!/usr/bin/env bash
# Automates the VisualSkills + Remotion + audio-library project setup.
#
# Usage:
#   ./setup-visualskills.sh [--project-dir DIR] [--install-opencode]
#
# Defaults: VisualSkills -> ~/VisualSkills, project -> ~/remotion.
# Idempotent: existing clones/projects/configs are kept, never overwritten.
# This script lives OUTSIDE both git repositories on purpose.
set -euo pipefail

VS_DIR="${VS_DIR:-$HOME/VisualSkills}"
VS_REPO="https://github.com/manojxshrestha/VisualSkills.git"
AUDIO_REPO="https://github.com/manojxshrestha/audio-library.git"
PROJECT_DIR="$HOME/remotion"
INSTALL_OPENCODE=0

while [ $# -gt 0 ]; do
  case "$1" in
    --project-dir) PROJECT_DIR="$2"; shift 2 ;;
    --install-opencode) INSTALL_OPENCODE=1; shift ;;
    *) echo "Unknown argument: $1" >&2; exit 2 ;;
  esac
done

echo "==> Checking prerequisites (node, npm, git)..."
for tool in node npm git; do
  command -v "$tool" >/dev/null || { echo "Missing required tool: $tool" >&2; exit 1; }
done
command -v ffmpeg >/dev/null || echo "NOTE: ffmpeg/ffprobe not found — needed later for QA loudness checks."

echo "==> VisualSkills -> $VS_DIR"
if [ -d "$VS_DIR/.git" ]; then
  echo "    already cloned, updating (ff-only)..."
  git -C "$VS_DIR" pull --ff-only || echo "    WARNING: pull failed (offline?), continuing with local copy."
else
  git clone "$VS_REPO" "$VS_DIR"
fi

echo "==> Remotion project -> $PROJECT_DIR"
if [ ! -f "$PROJECT_DIR/package.json" ]; then
  npx create-video@latest --yes --blank "$PROJECT_DIR"
else
  echo "    project already exists, keeping it."
fi
cd "$PROJECT_DIR"
[ -d node_modules ] || npm install

echo "==> Installing official Remotion Agent Skills..."
npx remotion skills add

echo "==> Audio library -> $PROJECT_DIR/audio-library"
if [ ! -d "$PROJECT_DIR/audio-library/music" ]; then
  git clone "$AUDIO_REPO" "$PROJECT_DIR/audio-library"
else
  echo "    audio library already present."
fi

echo "==> Writing visualskills.config.json (only if missing)..."
if [ ! -f "$PROJECT_DIR/visualskills.config.json" ]; then
  cat > "$PROJECT_DIR/visualskills.config.json" <<EOF
{
  "schemaVersion": "1.0",
  "projectId": "my-video",
  "seed": "my-video-seed-1",
  "visualskillsDir": "$VS_DIR",
  "catalogDir": "./vs/catalog",
  "publicAssetsDir": "./public/vs-assets",
  "deliveryProfile": null,
  "audioSources": [
    { "id": "audio-library", "path": "./audio-library" }
  ]
}
EOF
else
  echo "    config already exists, keeping it."
fi

echo "==> Linking VisualSkills skill + prompts into the project..."
mkdir -p "$PROJECT_DIR/.agents/skills"
ln -sfn "$VS_DIR/.agents/skills/visualskills" "$PROJECT_DIR/.agents/skills/visualskills"
ln -sfn "$VS_DIR/prompts" "$PROJECT_DIR/prompts"

echo "==> Linking VisualSkills skill globally for OpenCode (all projects)..."
mkdir -p "$HOME/.config/opencode/skills"
ln -sfn "$VS_DIR/.agents/skills/visualskills" "$HOME/.config/opencode/skills/visualskills"
echo "    ~/.config/opencode/skills/visualskills -> $VS_DIR/.agents/skills/visualskills"
echo "    (restart OpenCode to pick it up; you never need to mention the skill path in prompts)"

echo "==> Building audio catalogue (read-only inventory of the library)..."
node --input-type=module -e "
import { writeAudioCatalog } from 'file://$VS_DIR/scripts/audio/write-catalog.mjs';
const r = await writeAudioCatalog({ projectRoot: '$PROJECT_DIR', requestedUses: ['internal-testing'] });
console.log('catalogue:', r.catalog.assetCount, 'assets ->', r.catalogPath);
"

if [ "$INSTALL_OPENCODE" = "1" ]; then
  echo "==> Installing OpenCode..."
  curl -fsSL https://opencode.ai/v2/install | bash
  # shellcheck disable=SC1091
  source ~/.bashrc || true
fi

cat <<EOF

Setup complete.

Next steps:
  1. Start the preview dashboard (this terminal):
       cd $PROJECT_DIR && npm run dev
     -> open the printed Local URL (http://localhost:3000) in your browser.
  2. Open OpenCode in the project directory (another terminal):
       cd $PROJECT_DIR && opencode
     (not installed yet? run: curl -fsSL https://opencode.ai/v2/install | bash && source ~/.bashrc)
  3. Pick your best model and paste:
       Use the VisualSkills skill to make a <2-minute> <16:9> trailer for <your subject>.
       Use my audio library at $PROJECT_DIR/audio-library.
       Ask me anything you need.
EOF
