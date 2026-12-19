"""Which streets on the sheet are avenues or boulevards by name, read from the map's own vector tiles."""
import concurrent.futures, gzip, json, math, os, re, threading, urllib.request
import landmarks

SOURCE = "https://tiles.openfreemap.org/planet"
FIRST = r"avenue|av|ave|boulevard|boulevart|boul|bd|bld|blvd|avenida|avinguda|bulevar|bulevard|viale|avenyn|aleja|bulvár"
LAST = r"avenue|ave|boulevard|blvd|bulvarı|bulvar|allee|boulevarden|bulevardi"
AVENUE = re.compile(r"^(?!(?:rue|place|chemin|impasse|passage|square|all[ée]e|ruelle|route|quai|via|calle) )(?:(?:(?:petite?|grande?|ancienne?|nouvel(?:le)?|vieille) )?(?:%s)\b|.*\b(?:%s)(?: (?:n|s|e|w|north|south|east|west))?\.?$)|^\w+allee$" % (FIRST, LAST), re.I)
_tiles = None


def get(url):
    problem = None
    for _ in range(3):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "map-studio-local/1.0"}), timeout=20) as f:
                b = f.read()
            return gzip.decompress(b) if b[:2] == b"\x1f\x8b" else b
        except Exception as x:
            problem = x
    raise problem


def fields(b):
    """A protobuf message's (number, value) pairs."""
    i, n = 0, len(b)

    def varint():
        nonlocal i
        v = s = 0
        while True:
            c = b[i]
            i += 1
            v |= (c & 127) << s
            if c < 128:
                return v
            s += 7

    while i < n:
        k = varint()
        t = k & 7
        if t == 0:
            yield k >> 3, varint()
        elif t == 2:
            size = varint()
            yield k >> 3, b[i:i + size]
            i += size
        else:
            size = 8 if t == 1 else 4
            yield k >> 3, b[i:i + size]
            i += size


def names_in(tile):
    """Every street name in a vector tile."""
    out = set()
    for n, layer in fields(tile):
        if n != 3:
            continue
        parts = list(fields(layer))
        if next((v for k, v in parts if k == 1), b"") != b"transportation_name":
            continue
        keys = [v.decode("utf-8") for k, v in parts if k == 3]
        values = [next((t.decode("utf-8") for f, t in fields(v) if f == 1), None) for k, v in parts if k == 4]
        if "name" not in keys:
            continue
        want = keys.index("name")
        for k, feature in parts:
            if k != 2:
                continue
            tags = next((v for f, v in fields(feature) if f == 2), b"")
            nums, v, s = [], 0, 0
            for c in tags:
                v |= (c & 127) << s
                s += 7
                if c < 128:
                    nums.append(v)
                    v = s = 0
            for a, b in zip(nums[::2], nums[1::2]):
                if a == want and values[b]:
                    out.add(values[b])
    return out


def tile_names(z, x, y):
    global _tiles
    kept = landmarks.CACHE / "names" / ("%d_%d_%d.json" % (z, x, y))
    if kept.exists():
        return json.loads(kept.read_text("utf-8"))
    found = sorted(names_in(get(_tiles.format(z=z, x=x, y=y))))
    tmp = kept.with_suffix(".%d.tmp" % threading.get_ident())
    try:
        kept.parent.mkdir(parents=True, exist_ok=True)
        tmp.write_text(json.dumps(found, ensure_ascii=False), "utf-8")
        os.replace(tmp, kept)
    except OSError:  # kept only to save time
        pass
    return found


def avenues(cfg):
    """The names to letter as avenues and boulevards, or None when the map server cannot be reached."""
    global _tiles
    w, s, e, n = landmarks.bounds(cfg)
    row = lambda lat, k: int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * k)
    for z in range(14, 8, -1):
        k = 2 ** z
        xs, ys = range(int((w + 180) / 360 * k), int((e + 180) / 360 * k) + 1), range(row(n, k), row(s, k) + 1)
        if len(xs) * len(ys) <= 150:
            break
    try:
        if not _tiles:
            _tiles = json.loads(get(SOURCE))["tiles"][0]
        with concurrent.futures.ThreadPoolExecutor(8) as pool:
            lists = list(pool.map(lambda t: tile_names(z, *t), [(x, y) for x in xs for y in ys]))
    except Exception:
        return None
    return sorted({name for l in lists for name in l if AVENUE.search(name)})
