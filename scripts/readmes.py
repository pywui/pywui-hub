"""Writes web/public/readmes/: one page for each plugin that pywui brings.

    python3 scripts/readmes.py ../pywui

Those of scripts/readmes/ are written here. The others are parts of pywui's own documentation, whose
folder is the argument.
"""

import re
import sys
from pathlib import Path

HERE = Path(__file__).parent
GUIDE = "https://pywui.vercel.app/guide/"
# plugin: (chapter, its sections; all of it when there is none)
PARTS: dict[str, tuple[str, list[str]]] = {
    "store": ("guide/store", []),
    "sql": ("guide/sql", []),
    "reports": ("guide/reports", []),
    "documents": ("guide/documents", []),
    "audio": ("guide/audio", []),
    "updater": ("distribute/updates", []),
    "background": ("guide/android-background", []),
    "notification": ("guide/android-notifications", []),
    "deep-link": ("guide/links", ["Open the app from a link", "Sign in with a web site"]),
    "keyring": ("guide/links", ["Keep the token"]),
    "files": ("guide/files-assets", ["Ask the user for a file", "Give a file to the user"]),
    "share-target": ("guide/files-assets", ["Be in the share sheet"]),
    **{
        name: ("guide/android-hardware", [title])
        for name, title in {
            "device": "Device", "camera": "Camera", "scanner": "Scan a code", "microphone": "Microphone",
            "location": "Location", "sensors": "Sensors", "biometric": "Fingerprint",
        }.items()
    },
}


def sections(text: str) -> list[tuple[str, str]]:
    """The chapter's introduction, under "", then each `## Title` with its text."""
    out, title, lines, fenced = [], "", [], False
    for line in text.splitlines():
        if line.startswith("```"):
            fenced = not fenced
        if line.startswith("## ") and not fenced:
            out.append((title, "\n".join(lines)))
            title, lines = line[3:].strip(), []
        elif not (line.startswith("# ") and not fenced):
            lines.append(line)
    return [*out, (title, "\n".join(lines))]


def plain(text: str, chapter: str) -> str:
    """VitePress's own marks as ordinary Markdown."""
    out, quoted = [], False
    for line in text.splitlines():
        if m := re.match(r"::: (?:tip|warning|danger|info)\s*(.*)", line):
            quoted = True
            out += [f"> **{m[1]}**", ">"] if m[1] else []
        elif re.match(r":::", line):
            quoted = False
        else:
            out.append(f"> {line}".rstrip() if quoted else line)
    text = "\n".join(out)
    text = re.sub(r"^(>? ?```\w+) \[(.+?)\]", r"\1 \2", text, flags=re.M)
    folder = "https://pywui.vercel.app/" + chapter.rsplit("/", 1)[0] + "/"

    def link(m: re.Match[str]) -> str:
        to = m[1]
        if re.match(r"https?:|mailto:", to):
            return m[0]
        if to.startswith("#"):
            return f"](https://pywui.vercel.app/{chapter}{to})"
        base = "https://pywui.vercel.app" if to.startswith("/") else folder
        return f"]({base}{re.sub(r'[.]md(?=#|$)', '', to)})"

    return re.sub(r"\]\(([^)\s]+)\)", link, text).strip() + "\n"


def main() -> None:
    docs, to = Path(sys.argv[1]) / "website", HERE.parent / "web/public/readmes"
    to.mkdir(parents=True, exist_ok=True)
    for f in (HERE / "readmes").glob("*.md"):
        (to / f.name).write_text(f.read_text())
    for name, (chapter, wanted) in PARTS.items():
        found = sections((docs / f"{chapter}.md").read_text())
        if not wanted:
            text = "\n\n".join(f"## {t}\n{body}" if t else body for t, body in found)
        elif len(wanted) == 1:
            text = next(body for t, body in found if t == wanted[0]).replace("\n### ", "\n## ")
        else:
            text = "\n\n".join(f"## {t}\n{body}" for t, body in found if t in wanted)
        (to / f"{name}.md").write_text(plain(text, chapter))
    print(len(list(to.glob("*.md"))), "pages")


main()
