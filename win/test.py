"""Drives the finished Map Studio.exe the way a person would, and fails loudly. Usage: python win/test.py <exe> <folder for results>"""
import ctypes, json, os, subprocess, sys, tempfile, time, urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright

WAIT = "async (secs) => { const end = Date.now() + secs * 1000; while (Date.now() < end) { if (!stale() && !KINDS.some((k) => busy[k])) return true; await new Promise((r) => setTimeout(r, 200)) } return false }"


def check(what, ok, more=""):
    print(("ok    " if ok else "FAIL  ") + what, more, flush=True)
    if not ok:
        raise SystemExit(1)


def targets(port=9222):
    """The pages the app's browser engine says it has."""
    try:
        return [t for t in json.load(urllib.request.urlopen("http://127.0.0.1:%d/json" % port, timeout=5)) if "127.0.0.1" in t["url"]]
    except (OSError, ValueError):
        return []


def find_page(p, port=9222, secs=20):
    """Connect to the app's page. Only once it exists: a connection made earlier is not told about it."""
    end = time.time() + secs
    while time.time() < end:
        browser = p.chromium.connect_over_cdp("http://127.0.0.1:%d" % port)
        pages = [g for c in browser.contexts for g in c.pages if "127.0.0.1" in g.url]
        if pages:
            return pages[0]
        browser.close()
        time.sleep(0.5)


def drive(page, exports, shots):
    errors = []
    page.on("pageerror", lambda e: errors.append(str(e)))
    page.wait_for_function("typeof cfg !== 'undefined' && cfg && art.ornaments", timeout=90000)
    check("opens and draws the title", True)
    # The first map is all of central Paris: stop it, which also tests stopping.
    page.wait_for_function("busy.sheet && Date.now() - busy.sheet.since > 3000", timeout=60000)
    page.evaluate("halt()")
    page.wait_for_function("!KINDS.some((k) => busy[k])")
    check("stops a drawing", True)
    page.fill("#panel input[type=search]", "Uzès, Gard")
    page.click("#panel button:text-is('Find')")
    page.click("#panel button:has-text('Uzès')", timeout=30000)
    check("finds a town", page.evaluate("cfg.place.label").startswith("Uz"), page.evaluate("cfg.place.label"))
    page.evaluate("cfg.sheet = { ...cfg.sheet, width: 297, height: 210, scale: 4000 }; commit(); panel(); fit()")
    began = time.time()
    page.click("#draw")
    check("draws the finished map", page.evaluate(WAIT, 400) and not page.evaluate("Object.keys(problem).length"), "%d s %s" % (time.time() - began, page.evaluate("JSON.stringify(problem)")))
    page.screenshot(path=str(shots / "map.png"))
    page.click("#look")
    page.wait_for_timeout(500)
    page.screenshot(path=str(shots / "glass.png"))
    for kind, ending in (("pdf", ".pdf"), ("svg", ".svg")):
        page.evaluate("(kind) => api('/api/export', { cfg, kind })", kind)
        while (job := page.evaluate("api('/api/export')"))["state"] == "running":
            time.sleep(0.5)
        made = exports / (job["file"] or "none")
        check("exports " + kind, job["state"] == "done" and made.suffix == ending and made.stat().st_size > 100000, json.dumps(job, ensure_ascii=False))
        if kind == "pdf":
            import pypdfium2
            doc = pypdfium2.PdfDocument(str(made))
            w, h = [v / 72 * 25.4 for v in doc[0].get_size()]
            doc[0].render(scale=2).to_pil().convert("RGB").save(shots / "export.png")
            doc.close()
            check("PDF is A4", abs(w - 297) < 0.2 and abs(h - 210) < 0.2, "%.1f x %.1f mm" % (w, h))
    page.evaluate("retitle(0, 'Tested'); commit()")
    check("no page errors", not errors, errors)


def windows(exe, shots):
    user = ctypes.windll.user32
    # A folder name with accents and a space, as people have.
    home = Path(tempfile.mkdtemp()) / "Jérôme Müller"
    home.mkdir()
    env = {**os.environ, "MAP_STUDIO_DATA": str(home / "data"), "MAP_STUDIO_EXPORTS": str(home / "maps"), "MAP_STUDIO_DEBUG_PORT": "9222"}

    def message():
        """The text of an error box from the app, if one is up. It has the same title as the window."""
        box, said = user.FindWindowW("#32770", "Map Studio"), []
        if box:
            def each(child, _):
                buf = ctypes.create_unicode_buffer(2000)
                user.GetWindowTextW(child, buf, 2000)
                said.append(buf.value)
                return True
            user.EnumChildWindows(box, ctypes.WINFUNCTYPE(ctypes.c_bool, ctypes.c_void_p, ctypes.c_void_p)(each), 0)
        return " | ".join(t for t in said if t)

    def report():
        """What a person could see and the system knows, when something is stuck."""
        picture("stuck.png")
        print("message box:", message() or "none")
        try:
            print("debug targets:", urllib.request.urlopen("http://127.0.0.1:9222/json", timeout=5).read().decode()[:1500])
        except OSError as e:
            print("debug targets:", e)
        show = "Get-CimInstance Win32_Process | Where-Object { $_.Name -match 'Map Studio|msedgewebview2' } | ForEach-Object { $_.ProcessId.ToString() + ' ' + $_.Name + ' ' + $_.CommandLine }; Get-NetTCPConnection -State Listen | Where-Object { $_.LocalAddress -eq '127.0.0.1' } | ForEach-Object { 'listening ' + $_.LocalPort + ' by ' + $_.OwningProcess }"
        print(subprocess.run(["powershell", "-NoProfile", "-Command", show], capture_output=True, text=True).stdout[-6000:], flush=True)

    def running():
        return subprocess.run(["tasklist", "/FI", "IMAGENAME eq Map Studio.exe", "/FO", "CSV", "/NH"], capture_output=True, text=True).stdout.count("Map Studio.exe")

    def until(what, test, secs):
        end = time.time() + secs
        while time.time() < end:
            if test():
                return check(what, True)
            if message():
                break
            time.sleep(0.25)
        report()
        check(what, False)

    def picture(name):
        from PIL import ImageGrab
        try:
            ImageGrab.grab().save(shots / name)
        except OSError as e:
            print("no desktop picture:", e)

    for turn in ("first", "second"):
        began = time.time()
        proc = subprocess.Popen([exe], env=env)
        until("window opens, %s time" % turn, lambda: user.FindWindowW(None, "Map Studio"), 90)
        print("      after %.1f s" % (time.time() - began))
        with sync_playwright() as p:
            until("loads its page", targets, 60)
            page = find_page(p)
            if not page:
                report()
            check("shows the page", bool(page))
            if turn == "first":
                try:
                    drive(page, home / "maps", shots)
                    picture("window.png")
                except BaseException:
                    report()
                    raise
                again = subprocess.run([exe], env=env, timeout=60)
                check("a second copy steps aside", again.returncode == 0)
            else:
                page.wait_for_function("typeof cfg !== 'undefined' && cfg && art.ornaments", timeout=90000)
                check("remembers the map", page.evaluate("cfg.title.lines[0].text") == "Tested")
            user.PostMessageW(user.FindWindowW(None, "Map Studio"), 0x10, 0, 0)  # the window's close button
            until("closes", lambda: proc.poll() is not None, 20)
        until("leaves nothing running", lambda: running() == 0, 20)
    check("saves on closing", json.loads((home / "data" / "session.json").read_text("utf-8"))["cfg"]["title"]["lines"][0]["text"] == "Tested")


if __name__ == "__main__":
    folder = Path(sys.argv[2])
    folder.mkdir(parents=True, exist_ok=True)
    windows(str(Path(sys.argv[1]).resolve()), folder)
    print("All good.")
