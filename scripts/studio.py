"""Make what the studio loads: `python3 scripts/studio.py ../pywui`.

- web/public/studio/pywui.zip: the Python of pywui, without its compiled module;
- web/public/studio/wheels/: the packages every app needs, of the version Pyodide was made with;
- web/public/studio/js/: the npm package `pywui`, with those of Tauri that it needs;
- web/public/studio/projects/*.json: the projects to start from, as `pywui new` writes them, and
  examples of pywui.

It needs `../pywui/.venv` and, in `web/`, `npm install`.
"""

import base64
import hashlib
import json
import re
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.request
import zipfile
from pathlib import Path

pywui = Path(sys.argv[1]).resolve()
out = Path(__file__).parent.parent / "web/public/studio"
command = pywui / ".venv/bin/pywui"

version = re.search(r'^pywui = \{?.*?"([\d.]+)"|^## \[?v?([\d.]+)', (pywui / "python/pywui/CHANGELOG.md").read_text(), re.M)
number = next(filter(None, version.groups()))

# --- the Python of pywui
with zipfile.ZipFile(out / "pywui.zip", "w", zipfile.ZIP_DEFLATED, compresslevel=9) as z:

    def add(name: str, data: bytes) -> None:
        z.writestr(zipfile.ZipInfo(name, (2026, 1, 1, 0, 0, 0)), data, zipfile.ZIP_DEFLATED)

    for root in (pywui / "python/pywui/python", pywui / "python/pywui-core/src"):
        for path in sorted(root.rglob("*.py")):
            add(str(path.relative_to(root)), path.read_bytes())
    # what writes the TypeScript client
    add("pywui_cli/__init__.py", b"")
    add("pywui_cli/_gents.py", (pywui / "python/pywui-cli/src/pywui_cli/_gents.py").read_bytes())
    for name, project in (("pywui", "pywui"), ("pywui_core", "pywui-core")):
        text = (pywui / f"python/{project}/pyproject.toml").read_text()
        found = re.search(r'\[project\.entry-points\."pywui\.plugins"\]\n(.*?)(?=\n\[|\Z)', text, re.S)
        points = "\n".join(l.replace('"', "") for l in found[1].splitlines() if "=" in l and not l.startswith("#"))
        info = f"{name}-{number}.dist-info"
        add(f"{info}/METADATA", f"Metadata-Version: 2.1\nName: {project}\nVersion: {number}\n".encode())
        add(f"{info}/entry_points.txt", f"[pywui.plugins]\n{points}\n".encode())

# --- the packages: jsDelivr refuses some visitors, so those that every app needs are here
worker = (out / "worker.js").read_text()
release = re.search(r'PYODIDE = "([\d.]+)"', worker)[1]


def get(url: str) -> bytes:
    for i in range(12):
        try:
            return urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": "curl/8"}), timeout=60).read()
        except OSError:
            time.sleep(i)
    raise SystemExit(f"{url} does not answer")


lock = json.loads(get(f"https://unpkg.com/pyodide@{release}/pyodide-lock.json"))["packages"]
lock = {re.sub("[-_.]+", "-", k).lower(): v for k, v in lock.items()}
needed, todo = [], ["pydantic", "micropip", "anyio", "tzdata", "pillow"]
while todo:
    name = re.sub("[-_.]+", "-", todo.pop()).lower()
    if name in lock and lock[name] not in needed:
        needed.append(lock[name])
        todo += lock[name]["depends"]
(out / "wheels").mkdir(exist_ok=True)
for old in (out / "wheels").glob("*"):
    if old.name not in {p["file_name"] for p in needed}:
        old.unlink()
for p in needed:
    path = out / "wheels" / p["file_name"]
    if not path.exists():
        path.write_bytes(get(f"https://cdn.jsdelivr.net/pyodide/v{release}/full/{p['file_name']}"))
    if hashlib.sha256(path.read_bytes()).hexdigest() != p["sha256"]:
        path.unlink()
        raise SystemExit(f"{path.name} is damaged: start again")
names = json.dumps(sorted(p["file_name"] for p in needed))
(out / "worker.js").write_text(re.sub(r"const HERE = .*?;", lambda _: f"const HERE = {names};", worker, count=1, flags=re.S))

# --- the JavaScript of pywui: a module for each name one can import, and what they share
with tempfile.TemporaryDirectory() as tmp:
    subprocess.run(["npm", "install", "--prefix", tmp, "--ignore-scripts", "--no-audit", "--no-fund", "--silent", "pywui"], check=True)
    modules = Path(tmp).resolve() / "node_modules"
    entries = []

    def entry(name: str, target: object) -> None:
        while isinstance(target, dict):
            target = target.get("import") or target.get("default")
        if isinstance(target, str) and target.endswith(".js"):
            file = Path(tmp).resolve() / "in" / f"{name}.js"
            file.parent.mkdir(parents=True, exist_ok=True)
            source = json.dumps(name)
            file.write_text(f"export * from {source};")
            entries.append(str(file))

    for folder in [modules / "pywui", *sorted((modules / "@tauri-apps").iterdir())]:
        package = json.loads((folder / "package.json").read_text())
        exports = package.get("exports") or {".": package.get("module") or package["main"]}
        if not isinstance(exports, dict) or not any(k.startswith(".") for k in exports):
            exports = {".": exports}
        for key, target in exports.items():
            if key.startswith("./") and "*" in key:
                pattern = target
                while isinstance(pattern, dict):
                    pattern = pattern.get("import") or pattern.get("default")
                for path in folder.glob(pattern.removeprefix("./")):
                    entry(f"{package['name']}/{path.stem}", path.name)
            elif key == "." or key.startswith("./"):
                entry(package["name"] + key[1:].removesuffix(".js"), target)
    shutil.rmtree(out / "js", ignore_errors=True)
    esbuild = Path(__file__).parent.parent / "web/node_modules/.bin/esbuild"
    subprocess.run([esbuild, *entries, "--bundle", "--splitting", "--format=esm", "--minify", "--target=es2022", f"--outbase={Path(tmp).resolve() / 'in'}", f"--outdir={out / 'js'}", "--log-level=error"], cwd=tmp, check=True)
    print("js", json.loads((modules / "pywui/package.json").read_text())["version"], len(entries), "modules", sum(f.stat().st_size for f in (out / "js").rglob("*.js")) // 1000, "kB")

# --- what Pywui Go runs an app with, as `pywui go` sends it
cli = pywui / "python/pywui-cli/src/pywui_cli"
go = {"main.py": (cli / "_android_dev.py").read_text(), "changes": "", "pywui_cli/__init__.py": ""}
go |= {f"pywui_cli/{n}.py": (cli / f"{n}.py").read_text() for n in ("_runner", "_hot_reload", "_red_screen")}
(out / "go.json").write_text(json.dumps(go))

# --- the projects
SKIP = {"node_modules", ".venv", "dist", "target", "__pycache__", "frontend", "src-android", "src-ios", ".vscode", "e2e"}
TEXT = {".py", ".toml", ".ts", ".tsx", ".js", ".jsx", ".css", ".html", ".json", ".md", ".svg", ".typed", ""}


def read(folder: Path) -> dict:
    files = {}
    for path in sorted(folder.rglob("*")):
        name = path.relative_to(folder)
        if not path.is_file() or SKIP & set(name.parts) or name.name in ("package-lock.json", "uv.lock", "README.md"):
            continue
        if path.suffix in TEXT:
            files[str(name)] = path.read_text("utf-8")
        elif path.suffix == ".png":  # the others are made again by `pywui icon`
            files[str(name)] = {"b64": base64.b64encode(path.read_bytes()).decode()}
        elif path.suffix == ".ico":
            files[str(name)] = {"b64": base64.b64encode(path.read_bytes()).decode()}
    return files


projects = {}
with tempfile.TemporaryDirectory() as tmp:
    for key, title in (("react", "React"), ("preact", "Preact"), ("vanilla", "No framework")):
        subprocess.run([command, "new", "my-app", "-t", f"{key}-ts", "-m", "npm", "-y"], cwd=tmp, check=True, stdout=subprocess.DEVNULL)
        Path(tmp, "my-app").rename(Path(tmp, key))
        projects[key] = {"title": title, "files": read(Path(tmp, key))}
for key, title in (("coins", "Coins"), ("showcase", "Showcase"), ("phone", "Phone")):
    files = subprocess.run(["git", "archive", "HEAD", f"examples/{key}"], cwd=pywui, check=True, capture_output=True).stdout
    with tempfile.TemporaryDirectory() as tmp:
        subprocess.run(["tar", "-x", "-C", tmp], input=files, check=True)
        projects[key] = {"title": title, "files": read(Path(tmp, "examples", key))}
(out / "projects").mkdir(exist_ok=True)
for key, p in projects.items():
    (out / f"projects/{key}.json").write_text(json.dumps(p["files"], ensure_ascii=False, separators=(",", ":")))
    print(key, len(p["files"]), "files", sum(len(json.dumps(f)) for f in p["files"].values()) // 1000, "kB")
print("pywui", number, (out / "pywui.zip").stat().st_size // 1000, "kB")
