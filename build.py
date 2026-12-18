"""Turn the template and a set of choices into a drawland script."""
import json, math, re
from pathlib import Path
HERE = Path(__file__).resolve().parent

def build(cfg, view="full", only=None, detail=None, landmarks=None, avenues=None):
    p, s = cfg["place"], cfg["sheet"]
    lat, lng, w, h = float(p["lat"]), float(p["lng"]), float(s["width"]), float(s["height"])
    if view == "map":
        # `detail`: where the close-up's middle sits on the sheet (0..1) and its size in mm
        dx = (float(detail["x"]) - 0.5) * w * float(s["scale"]) / 1000
        dy = (float(detail["y"]) - 0.5) * h * float(s["scale"]) / 1000
        lng += dx / (111320 * math.cos(math.radians(lat)))
        lat -= dy / 111320
        w, h = float(detail["w"]), float(detail["h"])
    t = (HERE / "template.js").read_text("utf-8")
    js = lambda v: json.dumps(v, ensure_ascii=False, indent=2 if v is cfg else None)
    out = 'output({ lat: %.6f, lng: %.6f, width: "%gmm", height: "%gmm", scale: "1:%d" })' % (lat, lng, w, h, float(s["scale"]))
    for line, value in (("CFG", "const CFG = " + js(cfg)), ("VIEW", "const VIEW = " + js(view)), ("ONLY", "const ONLY = " + js(only)), ("LANDMARKS", "const LANDMARKS = " + js(landmarks)), ("AVENUES", "const AVENUES = " + js(avenues)), ("OUTPUT", out)):
        t, n = re.subn(r"(?m)^.*/\*%s\*/$" % line, lambda m: value, t)
        assert n == 1, line
    return t
