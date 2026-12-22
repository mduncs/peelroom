#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"
configuration="${PEELROOM_CONFIGURATION:-Debug}"
case "$configuration" in Debug|Release) ;; *) echo 'Use Debug or Release.' >&2; exit 2 ;; esac
case "${1:-mac}" in
    mac) scheme=PeelroomMac; destination="platform=macOS,arch=$(uname -m)"; products=$configuration
        : "${PEELROOM_SIGN_IDENTITY:?Set PEELROOM_SIGN_IDENTITY to the signing certificate SHA-1 hash.}" ;;
    ios) scheme=PeelroomPhone; destination="generic/platform=iOS"; products=$configuration-iphoneos ;;
    *) echo 'usage: ./build.sh [mac|ios]' >&2; exit 2 ;;
esac
export PEELROOM_POCKET="${PEELROOM_POCKET:-0}"
swiftFlags="${SWIFT_ACTIVE_COMPILATION_CONDITIONS:-}"
if [[ "${PEELROOM_QA_HOST:-0}" == 1 ]]; then
    [[ "${PEELROOM_BUNDLE_ID:-}" == *.qa ]] || { echo "Use a separate .qa bundle ID." >&2; exit 2; }
    swiftFlags="$swiftFlags PEELROOM_QA"
fi
if [[ "$PEELROOM_POCKET" == 1 ]]; then
    [[ -f ../offline/generated/Sources/SamSession.swift && -d ../offline/generated/Pocket ]] || {
        echo 'Stage the native model first: python3 offline/stage.py' >&2; exit 1
    }
    swiftFlags="$swiftFlags PEELROOM_POCKET"
fi
xcodegen generate --quiet
xcodebuild -quiet -project Peelroom.xcodeproj -scheme "$scheme" -configuration "$configuration" \
    -destination "$destination" -derivedDataPath "$PWD/DerivedData" -jobs "${BUILD_JOBS:-2}" \
    CODE_SIGNING_ALLOWED=NO ENABLE_DEBUG_DYLIB=NO \
    SWIFT_ACTIVE_COMPILATION_CONDITIONS="\$(inherited) $swiftFlags" PEELROOM_POCKET="$PEELROOM_POCKET" \
    PRODUCT_BUNDLE_IDENTIFIER="${PEELROOM_BUNDLE_ID:-org.peelroom.editor}" \
    PEELROOM_WEB_ROOT="${PEELROOM_WEB_ROOT:-$PWD/../web}" PEELROOM_MODELS="${PEELROOM_MODELS:-0}" build
app="$PWD/DerivedData/Build/Products/$products/Peelroom.app"
if [[ -n "${PEELROOM_SIGN_IDENTITY:-}" ]]; then
    [[ "$PEELROOM_SIGN_IDENTITY" =~ ^[0-9a-fA-F]{40}$ ]] || { echo "Expected a certificate SHA-1." >&2; exit 2; }
    codesign --force --sign "$PEELROOM_SIGN_IDENTITY" "$app" 2>/dev/null || { echo 'Signing failed.' >&2; exit 1; }
    codesign --verify --strict "$app"
    codesign -d -r- "$app" 2>&1 | grep -o 'anchor apple generic and certificate leaf'
fi
echo "$app"
