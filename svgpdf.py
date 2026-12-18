"""Turn a drawland SVG into a vector PDF at its exact size. The drawing is read as a stream, so size does not matter.

drawland writes one element a line: groups with a style, polylines, and paths made of M, L and Z.
"""
import os, re, zlib

MM = 72 / 25.4
STYLE = re.compile(r'style="([^"]*)"')
POINTS = re.compile(r' points="([^"]*)"')
PATH = re.compile(r' d="([^"]*)"')
FILL = re.compile(r' fill="([^"]*)"')
SIZE = re.compile(r'viewBox="0 0 ([\d.]+) ([\d.]+)"')
CAPS = {"butt": 0, "round": 1, "square": 2}


def rgb(color):
    c = color.lstrip("#")
    if len(c) == 3:
        c = "".join(x * 2 for x in c)
    try:
        return "%.4g %.4g %.4g" % tuple(int(c[i:i + 2], 16) / 255 for i in (0, 2, 4))
    except ValueError:
        return "0 0 0"


def trace(d):
    out = []
    for sub in d.replace(",", " ").split("M")[1:]:
        closed = "Z" in sub
        first, *rest = [p.strip() for p in sub.replace("Z", "").split("L")]
        out.append("%s m %s%s" % (first, "".join(p + " l " for p in rest), "h" if closed else ""))
    return "\n".join(out)


def convert(svg, pdf, paper="#ffffff", stopped=lambda: False, MM=MM, level=6):
    tmp = str(pdf) + ".part"
    try:
        with open(svg, encoding="utf-8") as src, open(tmp, "wb") as out:
            z, offsets, buf = zlib.compressobj(level), {}, []

            def obj(n, text):
                offsets[n] = out.tell()
                out.write(b"%d 0 obj\n" % n + text + b"\nendobj\n")

            out.write(b"%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")
            size, start = None, 0
            # What each open group sets: stroke, fill, width, cap. They pass down to the groups inside.
            stack = [{"stroke": "black", "fill": "black", "stroke-width": "0.1", "stroke-linecap": "round"}]
            for n, line in enumerate(src):
                if "<svg" in line:
                    size = [float(v) for v in SIZE.search(line).groups()]
                    offsets[4] = out.tell()
                    out.write(b"4 0 obj\n<</Length 5 0 R/Filter/FlateDecode>>stream\n")
                    start = out.tell()
                    w, h = size
                    buf.append("%.6f 0 0 %.6f 0 %.4f cm 1 j 1 J %s rg 0 0 %g %g re f" % (MM, -MM, h * MM, rgb(paper), w, h))
                if "<g" in line:
                    m = STYLE.search(line)
                    s = dict(p.split(":", 1) for p in m[1].split(";") if ":" in p) if m else {}
                    g = {**stack[-1], **{k.strip(): v.strip() for k, v in s.items()}}
                    stack.append(g)
                    buf.append("%s RG %s rg %s w %d J" % (rgb(g["stroke"]), rgb(g["fill"]), g["stroke-width"], CAPS.get(g["stroke-linecap"], 1)))
                elif "<polyline" in line:
                    m = POINTS.search(line)
                    if m and m[1].strip() and stack[-1]["stroke"] != "none":
                        first, _, rest = m[1].strip().partition(" ")
                        buf.append("%s m %s l S" % (first.replace(",", " "), (rest or first).replace(" ", " l ").replace(",", " ")))
                elif "<path" in line:
                    m, f = PATH.search(line), FILL.search(line)
                    g = stack[-1]
                    if m and (f[1] if f else g["fill"]) != "none":
                        if f and f[1] != g["fill"]:
                            g["fill"] = f[1]
                            buf.append(rgb(f[1]) + " rg")
                        buf.append(trace(m[1]) + " f*")
                if "</g>" in line:
                    stack.pop()
                    g = stack[-1]
                    buf.append("%s RG %s rg %s w %d J" % (rgb(g["stroke"]), rgb(g["fill"]), g["stroke-width"], CAPS.get(g["stroke-linecap"], 1)))
                if len(buf) > 4000:
                    out.write(z.compress(("\n".join(buf) + "\n").encode()))
                    buf = []
                    if stopped():
                        raise RuntimeError("Cancelled")
            if not size:
                raise RuntimeError("The drawing is not a drawland SVG")
            out.write(z.compress("\n".join(buf).encode()) + z.flush())
            length = out.tell() - start
            out.write(b"\nendstream\nendobj\n")
            obj(5, b"%d" % length)
            obj(1, b"<</Type/Catalog/Pages 2 0 R>>")
            obj(2, b"<</Type/Pages/Kids[3 0 R]/Count 1>>")
            obj(3, b"<</Type/Page/Parent 2 0 R/MediaBox[0 0 %.3f %.3f]/Contents 4 0 R/Resources<<>>>>" % (size[0] * MM, size[1] * MM))
            at = out.tell()
            out.write(b"xref\n0 6\n0000000000 65535 f \n" + b"".join(b"%010d 00000 n \n" % offsets[i] for i in range(1, 6)))
            out.write(b"trailer\n<</Size 6/Root 1 0 R>>\nstartxref\n%d\n%%%%EOF\n" % at)
        os.replace(tmp, pdf)
    finally:
        if os.path.exists(tmp):
            os.unlink(tmp)
