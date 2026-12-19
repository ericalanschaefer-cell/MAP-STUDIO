#!/bin/bash
# Makes "Map Studio.app". Usage: mac/build.sh <folder to put it in> [extra swiftc flags]
set -euo pipefail
src="$(cd "$(dirname "$0")/.." && pwd)"
out="${1:-$src}"; shift || true
work="$(mktemp -d)"; trap 'rm -rf "$work"' EXIT
app="$work/Map Studio.app"; res="$app/Contents/Resources"
mkdir -p "$app/Contents/MacOS" "$res/studio/lib"
cp "$src"/{server.py,build.py,landmarks.py,streetnames.py,svgpdf.py,system.py,template.js,default.json,styles.json,swatches.json,index.html,app.js,app.css} "$res/studio/"
# The renderer, with its licence.
pkg="$(/usr/bin/python3 -c 'import drawland,os;print(os.path.dirname(drawland.__file__))')"
cp -R "$pkg" "$res/studio/lib/drawland"; rm -rf "$res/studio/lib/drawland/__pycache__"
cp "$(dirname "$pkg")"/drawland-*.dist-info/licenses/LICENSE "$res/studio/lib/drawland/LICENSE"
swiftc -O "$@" "$src/mac/main.swift" -o "$app/Contents/MacOS/Map Studio" &
compile=$!
swiftc "$src/mac/icon.swift" -o "$work/icon"
"$work/icon" "$work/icon.png"
mkdir "$work/icon.iconset"
for s in 16 32 128 256 512; do
  sips -z $s $s "$work/icon.png" --out "$work/icon.iconset/icon_${s}x$s.png" >/dev/null
  sips -z $((s*2)) $((s*2)) "$work/icon.png" --out "$work/icon.iconset/icon_${s}x$s@2x.png" >/dev/null
done
iconutil -c icns "$work/icon.iconset" -o "$res/icon.icns"
wait $compile
cat > "$app/Contents/Info.plist" <<'P'
<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
<key>CFBundleName</key><string>Map Studio</string>
<key>CFBundleDisplayName</key><string>Map Studio</string>
<key>CFBundleIdentifier</key><string>local.map-studio</string>
<key>CFBundleExecutable</key><string>Map Studio</string>
<key>CFBundleIconFile</key><string>icon</string>
<key>CFBundlePackageType</key><string>APPL</string>
<key>CFBundleShortVersionString</key><string>1.0</string>
<key>CFBundleVersion</key><string>1</string>
<key>LSMinimumSystemVersion</key><string>14.0</string>
<key>LSApplicationCategoryType</key><string>public.app-category.graphics-design</string>
<key>NSHighResolutionCapable</key><true/>
<key>NSAppTransportSecurity</key><dict><key>NSAllowsLocalNetworking</key><true/></dict>
<key>NSHumanReadableCopyright</key><string>Maps drawn with drawland. Data from OpenStreetMap contributors.</string>
</dict></plist>
P
codesign --force -s - "$res/studio/lib/drawland/_drawland.abi3.so"
codesign --force -s - "$app"
codesign --verify --strict "$app"
rm -rf "$out/Map Studio.app"
mv "$app" "$out/"
echo "Made $out/Map Studio.app"
