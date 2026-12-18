# Map Studio

A Mac app for drawing vintage-style city maps, in the manner of the engraved plans of the 1780s. Pick any town, choose the fonts, colours, hatching and line widths, and export a PDF or SVG to print.

![Map Studio showing a map of Uzès](docs/screenshot.png)

**This is an early version, shared to collect opinions.** Please [tell me what you think](../../issues/new/choose).

## Install

You need a Mac with an Apple chip (M1 or later), macOS 14 or later, and an internet connection. So far it has only been tested on macOS 27.

1. Download `Map-Studio.dmg` from [Releases](../../releases), open it, and drag **Map Studio** to Applications.
2. Open it. macOS will refuse the first time, because the app is not registered with Apple. Go to **System Settings → Privacy & Security**, scroll down and click **Open Anyway**.
3. If macOS offers to install the *command line developer tools*, accept, then open the app again. They include Python, which the app needs.

If you would rather not open an unregistered app, the code is all here: see [Run from source](#run-from-source).

## First steps

1. Type a town in **Location & size** and press **Find**.
2. Drag the frame over the map. Pull its sides and corners to choose the area.
3. Change any setting, then press **Draw**. A small area takes seconds; a large one, such as the centre of Paris, can take a few minutes the first time.
4. Click a line of the title block to type on it.
5. **Preview** shows a magnifying glass. Slide it over the map, and scroll over it to enlarge more or less.
6. **Save as…** keeps your style as a preset. **Export…** writes to `Pictures/Map Studio`.

The scale decides how much detail is drawn, from every building to whole quarters. **Detail** overrides it.

## Your data

There is no account and no tracking. Maps and presets stay on your Mac, in `~/Library/Application Support/Map Studio`. To draw a map, the app asks these public services for the place you chose: OpenStreetMap's search (Nominatim) and Overpass servers, OpenFreeMap, Google Fonts, unpkg, the sources drawland uses for relief, and Paris open data for the districts of Paris.

If you publish a map, credit **© OpenStreetMap contributors**.

## Run from source

Needs macOS with Python 3.9 or later.

```bash
pip3 install --user drawland==0.6.1
python3 server.py
```

The app opens in your browser. `bash mac/build.sh <folder>` makes the Mac app instead; it needs Xcode's command line tools.

| File | What it does |
|---|---|
| `template.js` | The map itself: every layer and how it is drawn |
| `default.json`, `styles.json` | Starting settings and starter styles |
| `app.js`, `app.css`, `index.html` | The window |
| `server.py`, `build.py`, `landmarks.py`, `streetnames.py`, `svgpdf.py` | Drawing, map data and PDF export |
| `mac/` | The Mac app |

## Credits

Drawn with [drawland](https://github.com/piLeoni/drawland) by Pietro Leoni (MIT; its licence is included in the app). Map data © [OpenStreetMap](https://www.openstreetmap.org/copyright) contributors (ODbL), with tiles from [OpenFreeMap](https://openfreemap.org) and [OpenMapTiles](https://openmaptiles.org). Background map by [MapLibre](https://maplibre.org).
