#!/bin/sh
set -eu
cd "$(dirname "$0")"

team=${1:-${DEVELOPMENT_TEAM:-}}
if ! printf '%s\n' "$team" | grep -Eq '^[A-Z0-9]{10}$'; then
    echo '请指定用于签名的 Apple Team ID，例如 ./build.sh ABCDE12345' >&2
    exit 2
fi

xcodegen generate
xcodebuild -project DayleafWidget.xcodeproj -scheme DayleafCompanion \
    -configuration Release -destination 'platform=macOS' -derivedDataPath .build \
    DEVELOPMENT_TEAM="$team" build

app=.build/Build/Products/Release/DayleafCompanion.app
test -d "$app/Contents/PlugIns/DayleafExtension.appex"
codesign --verify --deep --strict "$app"
printf '构建成功。将以下应用移至应用程序目录后打开。\n%s/%s\n' "$PWD" "$app"
