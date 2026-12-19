"""Map Studio for Windows: the same page and server as on the Mac, in a window of their own."""
import sys

if sys.argv[1:2] == ["--drawland"]:  # this program also serves as the renderer it starts
    from drawland._drawland import cli
    sys.exit(cli(sys.argv[2:]))

import ctypes, os, threading, webbrowser
from pathlib import Path

NAME = "Map Studio"


def pictures():
    """The Pictures folder, wherever Windows or OneDrive keeps it."""
    buf = ctypes.create_unicode_buffer(260)
    return Path(buf.value) if ctypes.windll.shell32.SHGetFolderPathW(None, 39, None, 0, buf) == 0 and buf.value else Path.home() / "Pictures"


def say(text):
    ctypes.windll.user32.MessageBoxW(None, text, NAME, 0x40)


def main():
    user = ctypes.windll.user32
    main.only = ctypes.windll.kernel32.CreateMutexW(None, False, "Local\\MapStudio")
    if ctypes.windll.kernel32.GetLastError() == 183:  # already open: bring it forward
        there = user.FindWindowW(None, NAME)
        if there:
            user.ShowWindow(there, 9)
            user.SetForegroundWindow(there)
        return
    data = Path(os.environ.setdefault("MAP_STUDIO_DATA", str(Path(os.environ.get("LOCALAPPDATA") or Path.home()) / NAME)))
    data.mkdir(parents=True, exist_ok=True)
    os.environ.setdefault("MAP_STUDIO_EXPORTS", str(pictures() / NAME))
    import truststore
    truststore.inject_into_ssl()  # trust the same web certificates as Windows does
    import webview
    from webview.platforms import winforms
    if winforms.renderer != "edgechromium":
        say("Map Studio needs Microsoft's free WebView2 Runtime. Its download page opens next: install the Evergreen version, then open Map Studio again.")
        webbrowser.open("https://developer.microsoft.com/microsoft-edge/webview2/")
        return
    if os.environ.get("MAP_STUDIO_DEBUG_PORT"):  # for win/test.py
        webview.settings["REMOTE_DEBUGGING_PORT"] = int(os.environ["MAP_STUDIO_DEBUG_PORT"])
    import server
    port = server.open_port()

    class Page:
        def leave(self, busy):
            if leaving["done"]:
                return
            leaving["asked"] = False
            if busy and not window.create_confirmation_dialog(NAME, "An export is still running. Closing now cancels it. Close anyway?"):
                return
            leaving["done"] = True
            window.destroy()

    leaving = {"asked": False, "done": False}

    def closing():
        """Save the last change first, then close; after three seconds, close regardless."""
        if leaving["done"]:
            return True
        if not leaving["asked"]:
            leaving["asked"] = True
            threading.Thread(target=ask, daemon=True).start()
        return False

    def ask():
        timer = threading.Timer(3, lambda: leaving["asked"] and page.leave(False))
        timer.daemon = True
        timer.start()
        window.run_js("(async () => { let busy = false; try { await saveNow(); busy = (await api('/api/export')).state === 'running' } catch {} pywebview.api.leave(busy) })()")

    page = Page()
    small = user.GetSystemMetrics(0) < 1500
    window = webview.create_window(NAME, "http://127.0.0.1:%d/" % port, js_api=page, width=1440, height=900, min_size=(900, 600), maximized=small, text_select=False)
    window.events.closing += closing
    webview.start(gui="edgechromium", private_mode=False, storage_path=str(data / "web"))  # keeps the map library and background tiles for next time
    server.shut()
    os._exit(0)


if __name__ == "__main__":
    if "--app" in sys.argv:  # no window: the server alone, as the Mac app runs it
        import server
        server.serve_app()
    try:
        main()
    except Exception as e:
        say("Map Studio could not start.\n\n%s: %s" % (type(e).__name__, e))
        raise
