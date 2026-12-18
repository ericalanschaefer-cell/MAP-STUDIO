#!/usr/bin/env python3
"""Map Studio: a map-styling app on this computer. Python's standard library only.

Run `python3 server.py`; it opens http://127.0.0.1:8737 in the browser.
"""
import json, os, re, shutil, signal, subprocess, sys, tempfile, threading, time, unicodedata
import urllib.parse, urllib.request, webbrowser
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

import landmarks
import streetnames
import svgpdf
from build import build

HERE = Path(__file__).resolve().parent
# The Mac app keeps what you make outside itself; run from a folder, everything stays in that folder.
DATA = Path(os.environ.get("MAP_STUDIO_DATA") or HERE)
PRESETS, SESSION = DATA / "presets", DATA / "session.json"
EXPORTS = Path(os.environ.get("MAP_STUDIO_EXPORTS") or DATA / "exports")
landmarks.CACHE = DATA / "cache"
PORT = int(os.environ.get("MAP_STUDIO_PORT", "8737"))
STATIC = {"/": ("index.html", "text/html"), "/app.js": ("app.js", "text/javascript"), "/app.css": ("app.css", "text/css"), "/swatches.json": ("swatches.json", "application/json")}
ANSI = re.compile(r"\x1b\[[0-9;?]*[A-Za-z]")


def drawland():
    """The command that runs the renderer: the copy inside the Mac app, else the installed one."""
    if (HERE / "lib" / "drawland").is_dir():
        return [sys.executable, "-m", "drawland"]
    found = shutil.which("drawland")
    if found:
        return [found]
    for p in sorted(Path.home().glob("Library/Python/*/bin/drawland")) + [Path.home() / ".local/bin/drawland"]:
        if p.exists():
            return [str(p)]
    return None


def slug(name):
    s = unicodedata.normalize("NFKD", name).encode("ascii", "ignore").decode()
    return re.sub(r"[^A-Za-z0-9]+", "-", s).strip("-").lower()[:60] or "map"


def write_json(path, value):
    tmp = path.with_suffix(".tmp")
    tmp.write_text(json.dumps(value, ensure_ascii=False, indent=1), "utf-8")
    os.replace(tmp, path)


def read_presets():
    out = []
    for p in PRESETS.glob("*.json"):
        try:
            d = json.loads(p.read_text("utf-8"))
            out.append({"id": p.stem, "name": d["name"], "cfg": d["cfg"]})
        except (ValueError, KeyError, OSError):
            pass
    return sorted(out, key=lambda d: d["name"].lower())


def stop(proc):
    if proc and proc.poll() is None:
        try:
            os.killpg(proc.pid, signal.SIGTERM)
        except ProcessLookupError:
            pass


def why(log):
    """The part of drawland's output that says what went wrong."""
    rows = [l.strip() for l in ANSI.sub("", log).splitlines() if l.strip()]
    bad = [l for l in rows if "rror" in l or l.startswith("✗")]
    return "\n".join((bad or rows)[-4:]) or "The renderer stopped without a message."


class Previews:
    """One running preview per kind; a newer request stops the older one."""
    lock = threading.Lock()
    running = {}

    @classmethod
    def render(cls, req):
        tool = drawland()
        if not tool:
            return 500, "drawland is not installed. Run: pip3 install --user drawland"
        view = req["view"]
        if view not in ("map", "base", "ornaments", "sheet"):
            return 400, "Unknown preview"
        with tempfile.TemporaryDirectory() as d:
            js, svg = Path(d) / "preview.js", Path(d) / "preview.svg"
            known = landmarks.cached(req["cfg"]) if view in ("map", "sheet") else None
            if known:
                shutil.copy(known, Path(d) / "landmarks.geojson")
            js.write_text(build(req["cfg"], view, req.get("only"), req.get("detail"), "landmarks.geojson" if known else None, streetnames.avenues(req["cfg"]) if view in ("map", "sheet") else None), "utf-8")
            with cls.lock:
                stop(cls.running.get(view))
                p = subprocess.Popen(tool + [str(js), "-o", str(svg), "--slices", "whole", "--decimals", "3"], stdout=subprocess.PIPE, stderr=subprocess.STDOUT, start_new_session=True)
                cls.running[view] = p
            try:
                out = p.communicate(timeout=3600 if view == "sheet" else 240)[0].decode("utf-8", "replace")
            except subprocess.TimeoutExpired:
                stop(p)
                p.communicate()
                return 500, "The drawing took too long and was stopped."
            with cls.lock:
                if cls.running.get(view) is not p:
                    return 409, "Replaced by a newer preview"
            if p.returncode or not svg.exists():
                return 500, why(out)
            if view == "sheet":
                return cls.picture(req["cfg"], svg, Path(d), lambda: cls.running.get(view) is not p)
            return 200, svg.read_text("utf-8")

    @staticmethod
    def picture(cfg, svg, folder, stopped):
        """The finished map has too many lines for a page to hold, so it is shown as a picture."""
        pdf, png = folder / "sheet.pdf", folder / "sheet.png"
        size = cfg["sheet"]
        try:
            svgpdf.convert(svg, pdf, cfg["paper"], stopped, 5000 / max(float(size["width"]), float(size["height"])), 1)
        except RuntimeError:
            if stopped():
                return 409, "Stopped"
            raise
        r = subprocess.run(["sips", "-s", "format", "png", str(pdf), "--out", str(png)], stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        return (409, "Stopped") if stopped() else (200, png.read_bytes()) if png.exists() else (500, r.stdout.decode("utf-8", "replace")[-300:])

    @classmethod
    def halt(cls):
        with cls.lock:
            for view, p in list(cls.running.items()):
                cls.running[view] = None
                stop(p)


class Export:
    """The finished file, rendered in the background; one at a time."""
    lock = threading.Lock()
    job = None

    @classmethod
    def start(cls, cfg, kind):
        if kind not in ("svg", "pdf", "plotter", "script"):
            raise ValueError("Unknown format")
        with cls.lock:
            if cls.job and cls.job["state"] == "running":
                raise ValueError("An export is already running")
            stem = "%s-%s" % (slug(cfg["place"].get("label") or cfg["name"]), time.strftime("%Y%m%d-%H%M%S"))
            cls.job = {"state": "running", "kind": kind, "step": "Starting", "started": time.time(), "stem": stem, "proc": None, "file": None, "error": None, "cancel": False}
            threading.Thread(target=cls.run, args=(cls.job, json.loads(json.dumps(cfg))), daemon=True).start()

    @classmethod
    def run(cls, job, cfg):
        try:
            cfg["output"]["plotter"] = job["kind"] == "plotter"
            EXPORTS.mkdir(parents=True, exist_ok=True)
            if job["kind"] == "script":
                result = EXPORTS / (job["stem"] + ".js")
                result.write_text(build(cfg, avenues=streetnames.avenues(cfg)), "utf-8")
            else:
                tool = drawland()
                if not tool:
                    raise RuntimeError("drawland is not installed. Run: pip3 install --user drawland")
                known = None
                if cfg["output"]["exactPublic"]:
                    job["step"] = "Fetching the outlines of public buildings"
                    known = landmarks.wait(cfg, lambda: job["cancel"])
                    if job["cancel"]:
                        raise RuntimeError("Cancelled")
                    if not known:
                        job["note"] = "OpenStreetMap's query servers did not answer, so the public buildings are estimated. Export again later for their true outlines."
                        cfg["output"]["exactPublic"] = False
                with tempfile.TemporaryDirectory() as d:
                    if known:
                        shutil.copy(known, Path(d) / "landmarks.geojson")
                    js = Path(d) / "map.js"
                    js.write_text(build(cfg, landmarks="landmarks.geojson" if known else None, avenues=streetnames.avenues(cfg)), "utf-8")
                    svg = Path(d) / "map.svg"
                    cls.call(job, tool + [str(js), "-o", str(svg), "--slices", "whole", "--decimals", "3"])
                    if job["kind"] == "pdf":
                        job["step"] = "Making the PDF"
                        result = EXPORTS / (job["stem"] + ".pdf")
                        svgpdf.convert(svg, result, cfg["paper"], lambda: job["cancel"])
                    else:
                        result = EXPORTS / (job["stem"] + ("-plotter" if job["kind"] == "plotter" else "") + ".svg")
                        shutil.move(str(svg), str(result))
            job.update(file=result.name, size=result.stat().st_size, state="done", step="Done")
        except Exception as e:  # reported in the app
            job.update(state="cancelled" if job["cancel"] else "failed", error=str(e))
        job["ended"] = time.time()

    @classmethod
    def call(cls, job, cmd):
        p = subprocess.Popen(["nice", "-n", "5"] + cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, start_new_session=True)
        job["proc"] = p
        if job["cancel"]:
            stop(p)
        tail = []
        for raw in p.stdout:
            l = ANSI.sub("", raw.decode("utf-8", "replace")).strip()
            if l:
                tail = (tail + [l])[-40:]
                job["step"] = l[:140]
        if p.wait():
            raise RuntimeError("Cancelled" if job["cancel"] else why("\n".join(tail)))

    @classmethod
    def status(cls):
        j = cls.job
        if not j:
            return {"state": "idle"}
        return {**{k: j.get(k) for k in ("state", "kind", "step", "file", "size", "error", "note")}, "seconds": round((j.get("ended") or time.time()) - j["started"])}


class Handler(BaseHTTPRequestHandler):
    protocol_version = "HTTP/1.1"

    def log_message(self, *a):
        pass

    def send(self, code, body, kind="application/json"):
        data = body if isinstance(body, bytes) else (body if isinstance(body, str) else json.dumps(body, ensure_ascii=False)).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", kind + "; charset=utf-8")
        self.send_header("Content-Length", str(len(data)))
        self.send_header("Cache-Control", "no-store")
        self.send_header("X-Content-Type-Options", "nosniff")
        self.end_headers()
        self.wfile.write(data)

    def local(self):
        """Only this computer's own page may talk to the app."""
        return self.headers.get("Host") in ("127.0.0.1:%d" % PORT, "localhost:%d" % PORT)

    def do_GET(self):
        try:
            if not self.local():
                return self.send(403, "Forbidden", "text/plain")
            url = urllib.parse.urlparse(self.path)
            if url.path in STATIC:
                name, kind = STATIC[url.path]
                return self.send(200, (HERE / name).read_bytes(), kind)
            if url.path == "/api/state":
                default = json.loads((HERE / "default.json").read_text("utf-8"))
                try:
                    session = json.loads(SESSION.read_text("utf-8"))
                except (OSError, ValueError):
                    session = None
                return self.send(200, {"default": default, "styles": json.loads((HERE / "styles.json").read_text("utf-8")), "presets": read_presets(), "session": session, "drawland": bool(drawland()), "pdf": True})
            if url.path == "/api/export":
                return self.send(200, Export.status())
            if url.path == "/api/find":
                q = urllib.parse.parse_qs(url.query).get("q", [""])[0][:200]
                u = "https://nominatim.openstreetmap.org/search?" + urllib.parse.urlencode({"q": q, "format": "json", "limit": 6})
                r = urllib.request.Request(u, headers={"User-Agent": "map-studio-local/1.0"})
                with urllib.request.urlopen(r, timeout=15) as f:
                    found = json.load(f)
                return self.send(200, [{"label": x["display_name"], "lat": float(x["lat"]), "lng": float(x["lon"])} for x in found])
            self.send(404, {"error": "Not found"})
        except (BrokenPipeError, ConnectionResetError):
            pass
        except Exception as e:
            self.send(500, {"error": str(e)})

    def do_POST(self):
        try:
            # The header cannot be sent by another site's page without this app's consent.
            if not self.local() or self.headers.get("X-Map-Studio") != "1":
                self.close_connection = True
                return self.send(403, "Forbidden", "text/plain")
            size = int(self.headers.get("Content-Length") or 0)
            if size > 2000000:
                self.close_connection = True
                return self.send(413, {"error": "Too large"})
            req = json.loads(self.rfile.read(size) or b"{}")
            if self.path == "/api/render":
                code, body = Previews.render(req)
                return self.send(code, body if code == 200 else {"error": body}, ("image/png" if isinstance(body, bytes) else "image/svg+xml") if code == 200 else "application/json")
            if self.path == "/api/stop":
                Previews.halt()
                return self.send(200, {})
            if self.path == "/api/landmarks":
                return self.send(200, {"state": landmarks.status(req["cfg"])})
            if self.path == "/api/session":
                write_json(SESSION, req)
                return self.send(200, {})
            if self.path == "/api/preset/save":
                name = str(req["name"]).strip()[:80]
                if not name:
                    raise ValueError("Give the preset a name")
                same = [p for p in read_presets() if p["name"] == name]
                key = same[0]["id"] if same else slug(name)
                n = 2
                while not same and (PRESETS / (key + ".json")).exists():
                    key = "%s-%d" % (slug(name), n)
                    n += 1
                PRESETS.mkdir(exist_ok=True)
                write_json(PRESETS / (key + ".json"), {"name": name, "cfg": req["cfg"]})
                return self.send(200, {"id": key, "presets": read_presets()})
            if self.path == "/api/preset/delete":
                if any(p["id"] == req["id"] for p in read_presets()):
                    (PRESETS / (req["id"] + ".json")).unlink()
                return self.send(200, {"presets": read_presets()})
            if self.path == "/api/export":
                Export.start(req["cfg"], req["kind"])
                return self.send(200, Export.status())
            if self.path == "/api/export/cancel":
                if Export.job and Export.job["state"] == "running":
                    Export.job["cancel"] = True
                    stop(Export.job["proc"])
                return self.send(200, Export.status())
            if self.path == "/api/reveal":
                f = Export.job and Export.job.get("file")
                subprocess.run(["open", "-R", str(EXPORTS / f)] if f else ["open", str(EXPORTS)])
                return self.send(200, {})
            self.send(404, {"error": "Not found"})
        except (BrokenPipeError, ConnectionResetError):
            pass
        except Exception as e:
            self.send(400, {"error": str(e) or type(e).__name__})


def stop_all():
    for p in list(Previews.running.values()) + ([Export.job["proc"]] if Export.job else []):
        stop(p)


def serve_app():
    """Inside the Mac app: any free port, told to the app, until the app closes our input."""
    global PORT
    server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
    server.daemon_threads = True
    PORT = server.server_address[1]
    threading.Thread(target=server.serve_forever, daemon=True).start()
    print("PORT %d" % PORT, flush=True)
    sys.stdin.read()
    if Export.job:
        Export.job["cancel"] = True
    stop_all()
    os._exit(0)


if __name__ == "__main__":
    if "--app" in sys.argv:
        serve_app()
    address = "http://127.0.0.1:%d" % PORT
    try:
        server = ThreadingHTTPServer(("127.0.0.1", PORT), Handler)
    except OSError:
        print("Map Studio seems to be running already: " + address)
        webbrowser.open(address)
        sys.exit()
    server.daemon_threads = True
    print("Map Studio is running at %s\nKeep this window open while you work. Press Ctrl+C to quit." % address)
    if "--no-open" not in sys.argv:
        webbrowser.open(address)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        stop_all()
