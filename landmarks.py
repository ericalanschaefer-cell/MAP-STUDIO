"""Outlines of churches and public buildings from OpenStreetMap, fetched once per area and kept in cache/."""
import json, math, os, threading, time, urllib.parse, urllib.request
from pathlib import Path

CACHE = Path(__file__).resolve().parent / "cache"
SERVERS = ("https://overpass-api.de/api/interpreter", "https://overpass.private.coffee/api/interpreter", "https://overpass.kumi.systems/api/interpreter")
# The same choice of buildings as the template's PUBLIC_TAGS.
WANTED = (
    '["building"~"^(church|cathedral|chapel|basilica|public|government|civic|palace|museum|hospital|university|townhall)$"]',
    '["amenity"~"^(place_of_worship|townhall|hospital|library|university|courthouse)$"]',
    '["tourism"="museum"]',
    '["historic"~"^(palace|castle)$"]',
)
lock = threading.Lock()
jobs = {}


def bounds(cfg):
    """The sheet's ground, rounded outward: west, south, east, north."""
    p, s = cfg["place"], cfg["sheet"]
    lat, lng, k = float(p["lat"]), float(p["lng"]), float(s["scale"]) / 2000 / 111320
    dy, dx = float(s["height"]) * k, float(s["width"]) * k / math.cos(math.radians(lat))
    g = 100
    return (math.floor((lng - dx) * g) / g, math.floor((lat - dy) * g) / g, math.ceil((lng + dx) * g) / g, math.ceil((lat + dy) * g) / g)


def cached(cfg):
    w, s, e, n = bounds(cfg)
    for f in CACHE.glob("landmarks_*.geojson"):
        try:
            a, b, c, d = map(float, f.stem.split("_")[1:])
        except ValueError:
            continue
        if a <= w and b <= s and c >= e and d >= n:
            return f
    return None


def stitch(pieces):
    """Join way pieces end to end into closed rings."""
    rings, left = [], [list(p) for p in pieces if len(p) > 1]
    while left:
        ring = left.pop()
        while ring[0] != ring[-1]:
            for i, p in enumerate(left):
                if p[0] == ring[-1]:
                    ring += p[1:]
                elif p[-1] == ring[-1]:
                    ring += p[-2::-1]
                else:
                    continue
                left.pop(i)
                break
            else:
                break
        if ring[0] == ring[-1] and len(ring) > 3:
            rings.append(ring)
    return rings


def inside(pt, ring):
    x, y = pt
    hit = False
    for (x1, y1), (x2, y2) in zip(ring, ring[1:]):
        if (y1 > y) != (y2 > y) and x < (x2 - x1) * (y - y1) / (y2 - y1) + x1:
            hit = not hit
    return hit


def to_geojson(elements):
    out = []
    pts = lambda geo: [[g["lon"], g["lat"]] for g in geo or [] if g]
    for e in elements:
        if e["type"] == "way":
            ring = pts(e.get("geometry"))
            polys = [[ring]] if len(ring) > 3 and ring[0] == ring[-1] else []
        else:
            ways = [m for m in e.get("members", []) if m["type"] == "way" and m.get("geometry")]
            polys = [[r] for r in stitch([pts(m["geometry"]) for m in ways if m.get("role") != "inner"])]
            for hole in stitch([pts(m["geometry"]) for m in ways if m.get("role") == "inner"]):
                home = next((p for p in polys if inside(hole[0], p[0])), None)
                if home:
                    home.append(hole)
        if polys:
            out.append({"type": "Feature", "properties": e.get("tags", {}), "geometry": {"type": "MultiPolygon", "coordinates": polys}})
    return {"type": "FeatureCollection", "features": out}


def fetch(box):
    w, s, e, n = box
    q = "[out:json][timeout:90];(%s);out tags geom;" % "".join("%s%s(%s,%s,%s,%s);" % (kind, t, s, w, n, e) for t in WANTED for kind in ("way", "relation"))
    problem = None
    # These free servers are often busy for a moment: go round them three times.
    for i, url in enumerate(SERVERS * 3):
        if i and i % len(SERVERS) == 0:
            time.sleep(4 * i / len(SERVERS))
        try:
            r = urllib.request.Request(url, data=urllib.parse.urlencode({"data": q}).encode(), headers={"User-Agent": "map-studio-local/1.0"})
            with urllib.request.urlopen(r, timeout=100) as f:
                d = json.load(f)
            if d.get("remark") and not d["elements"]:
                raise RuntimeError(d["remark"])
            CACHE.mkdir(exist_ok=True)
            path = CACHE / ("landmarks_%s_%s_%s_%s.geojson" % box)
            tmp = path.with_suffix(".tmp")
            tmp.write_text(json.dumps(to_geojson(d["elements"])), "utf-8")
            os.replace(tmp, path)
            return
        except Exception as x:
            problem = x
    raise RuntimeError("OpenStreetMap's query servers did not answer (%s)" % problem)


def status(cfg):
    """ready, loading or failed; starts the download when it is needed."""
    if cached(cfg):
        return "ready"
    box = bounds(cfg)
    with lock:
        j = jobs.get(box)
        if j == "loading":
            return j
        if isinstance(j, float) and time.time() - j < 45:  # failed a moment ago
            return "failed"
        jobs[box] = "loading"

    def work():
        try:
            fetch(box)
            jobs[box] = None
        except Exception:
            jobs[box] = time.time()

    threading.Thread(target=work, daemon=True).start()
    return "loading"


def wait(cfg, stopped=lambda: False):
    """For an export: the file once it is there, or None when it cannot be had."""
    while not stopped():
        s = status(cfg)
        if s != "loading":
            return cached(cfg)
        time.sleep(0.5)
    return None
