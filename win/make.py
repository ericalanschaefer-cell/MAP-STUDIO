"""Makes "Map Studio.exe". On Windows: pip install -r win/requirements.txt, then python win/make.py"""
import os, sys
from pathlib import Path
import PyInstaller.__main__

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
OUT = Path(sys.argv[1] if len(sys.argv) > 1 else ROOT / "dist").resolve()
args = [str(HERE / "app.py"), "--name", "Map Studio", "--onefile", "--windowed", "--noconfirm", "--clean",
        "--paths", str(ROOT), "--distpath", str(OUT), "--workpath", str(OUT / "work"), "--specpath", str(OUT / "work"),
        "--collect-all", "drawland", "--collect-all", "pypdfium2", "--collect-all", "pypdfium2_raw", "--copy-metadata", "drawland", "--hidden-import", "PIL.PngImagePlugin"]
for f in ("template.js", "default.json", "styles.json", "swatches.json", "index.html", "app.js", "app.css"):
    args += ["--add-data", "%s%s." % (ROOT / f, os.pathsep)]
if os.name == "nt":
    args += ["--icon", str(HERE / "icon.ico"), "--version-file", str(HERE / "version.txt"), "--copy-metadata", "pywebview"]
PyInstaller.__main__.run(args)
