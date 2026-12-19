"""What differs between macOS and Windows: running the renderer, making pictures, opening folders."""
import os, signal, subprocess, sys

WINDOWS = os.name == "nt"


def start(cmd, gentle=False):
    """Run a command whose output we read; `gentle` leaves the computer responsive."""
    if WINDOWS:
        flags = subprocess.CREATE_NO_WINDOW | (subprocess.BELOW_NORMAL_PRIORITY_CLASS if gentle else 0)
        return subprocess.Popen(cmd, stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, creationflags=flags)
    return subprocess.Popen((["nice", "-n", "5"] if gentle else []) + cmd, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, start_new_session=True)


def stop(proc):
    """Stop a command from `start`, and everything it started."""
    if proc and proc.poll() is None:
        if WINDOWS:
            subprocess.run(["taskkill", "/T", "/F", "/PID", str(proc.pid)], stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, creationflags=subprocess.CREATE_NO_WINDOW)
            return
        try:
            os.killpg(proc.pid, signal.SIGTERM)
        except ProcessLookupError:
            pass


def picture(pdf, png):
    """A PDF page as a PNG, one pixel a point. Returns what went wrong, or None."""
    if sys.platform == "darwin" and not os.environ.get("MAP_STUDIO_PDFIUM"):
        r = subprocess.run(["sips", "-s", "format", "png", str(pdf), "--out", str(png)], stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        return None if os.path.exists(png) else r.stdout.decode("utf-8", "replace")[-300:]
    try:
        import pypdfium2
    except ImportError:
        return "Pictures need pypdfium2. Run: pip install pypdfium2 pillow"
    doc = pypdfium2.PdfDocument(str(pdf))
    try:
        doc[0].render(scale=1).to_pil().convert("RGB").save(str(png), compress_level=1)
    finally:
        doc.close()


def reveal(folder, name=None):
    """Show a file in its folder, or just the folder."""
    if WINDOWS:
        if name:
            subprocess.Popen('explorer /select,"%s"' % (folder / name))
        else:
            os.startfile(str(folder))
    elif sys.platform == "darwin":
        subprocess.run(["open", "-R", str(folder / name)] if name else ["open", str(folder)])
    else:
        subprocess.run(["xdg-open", str(folder)])
