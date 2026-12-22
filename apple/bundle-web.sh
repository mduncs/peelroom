#!/bin/bash
set -euo pipefail
editor_root="$(cd "$(dirname "$0")/.." && pwd -P)"
source_root="${PEELROOM_WEB_ROOT:-$editor_root/web}"
resources="${TARGET_BUILD_DIR:?}/${UNLOCALIZED_RESOURCES_FOLDER_PATH:?}"
case "$resources" in
    *.app|*.app/Contents/Resources) ;;
    *) echo "error: Expected the app's built resources directory" >&2; exit 1 ;;
esac
dest="$resources/web"
if [[ ! -f "$source_root/index.html" ]]; then
    echo "error: Missing Peelroom web/index.html" >&2
    exit 1
fi
# Xcode can reuse an old bundle after the pack switches change. Move only
# obsolete generated packs aside, never the staged sources or user files.
park_generated_pack() {
    if [[ -e "$1" || -L "$1" ]]; then
        local old
        old="$(mktemp -d "${TEMP_DIR:?}/peelroom-previous.XXXXXXXX")"
        mv "$1" "$old/"
    fi
}
mkdir -p "$dest" "$resources/models" "$resources/offline"
cp "$editor_root/LICENSE" "$resources/LICENSE"
cp "$editor_root/NOTICES.md" "$resources/NOTICES.md"
cp "$editor_root/models/NOTICES.md" "$resources/models/NOTICES.md"
cp "$editor_root/offline/NOTICES.md" "$resources/offline/NOTICES.md"
exclude=("--exclude=.*")
if [[ "${PEELROOM_MODELS:-0}" != 1 ]]; then
    exclude+=(--exclude=/providers/runtime --exclude=/providers/weights)
    park_generated_pack "$dest/providers/runtime"
    park_generated_pack "$dest/providers/weights"
fi
# Never follow symlinks outside of the static site.
rsync -rt "${exclude[@]}" "$source_root/" "$dest/"
if [[ "${PEELROOM_POCKET:-0}" == 1 ]]; then
    src="$editor_root/offline/generated/Pocket"
    if [[ ! -f "$src/mobile_sam_prompt_encoder_weights.json" ]]; then
        echo "error: Stage the offline picker first." >&2; exit 1
    fi
    ditto "$src" "$resources/Pocket"
else
    park_generated_pack "$resources/Pocket"
fi
