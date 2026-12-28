"""Make the pictures that show when someone shares a link: `python scripts/cards.py CHROME`.

It writes web/public/cards/*.jpg, 1200 x 630. It needs `pip install playwright` and the path of a
Chrome, and for the studio's card, the site running on http://localhost:3111.
Plugins and the apps that people add get theirs from the server: `opengraph_image.bloodx`.
"""

import base64
import re
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

web = Path(__file__).parent.parent / "web"
data = lambda path, kind: f"data:{kind};base64,{base64.b64encode((web / 'public' / path).read_bytes()).decode()}"
LOGO = data("icon.svg", "image/svg+xml")

PAGE = """<!doctype html><style>
@font-face { font-family: Geist; src: url(%s); font-weight: 600 } @font-face { font-family: Geist; src: url(%s); font-weight: 400 }
* { box-sizing: border-box; margin: 0 } body { width: 1200px; height: 630px; overflow: hidden; background: #24567d; color: #fff; font-family: Geist; position: relative }
.text { position: absolute; left: 64px; top: 0; height: 630px; width: %s; display: flex; flex-direction: column; justify-content: center }
.brand { position: absolute; left: 64px; top: 52px; display: flex; align-items: center; gap: 16px; font-size: 28px; font-weight: 600 } .brand img { width: 52px; height: 52px; padding: 7px; border-radius: 13px; background: #fff }
h1 { font-size: %spx; line-height: 1.06; letter-spacing: -.03em; font-weight: 600; text-wrap: balance } p { margin-top: 22px; font-size: 30px; line-height: 1.35; color: #dbe8f2; text-wrap: pretty }
.shot { position: absolute; left: 600px; top: 84px; width: 760px; border-radius: 14px; box-shadow: 0 24px 60px #0007; display: block }
.wall { position: absolute; left: 640px; top: -40px; width: 700px; display: grid; grid-template-columns: 1fr 1fr; gap: 18px; rotate: -5deg } .wall img { width: 100%%; border-radius: 10px; box-shadow: 0 10px 26px #0005; display: block }
</style><div class="brand"><img src="%s">Pywui Hub</div><div class="text"><h1>%s</h1><p>%s</p></div>%s"""


def card(title: str, line: str, picture: str = "") -> str:
    big = 76 if len(title) < 14 else 62 if len(title) < 30 else 54
    fonts = [data(f"fonts/Geist-{w}.ttf", "font/ttf") for w in ("SemiBold", "Regular")]
    return PAGE % (*fonts, "500px" if picture else "1000px", big if picture else 88, LOGO, title, line, picture)


catalog = (web / "catalog.blood").read_text()
examples = re.findall(r'^        \("([\w-]+)", "([^"]+)", "([^"]+)", (?:COMPUTERS|EVERYWHERE|PHONES|"[mwlai]+")\)$', catalog.split("pub fn examples()")[1], re.M)
shown = [e for e in examples if (web / f"public/previews/{e[0]}.webp").exists()]
shot = lambda src: f'<img class="shot" src="{src}">'
wall = '<div class="wall">' + "".join(f'<img src="{data(f"previews/{e[0]}-640.webp", "image/webp")}">' for e in shown) + "</div>"

with sync_playwright() as p:
    browser = p.chromium.launch(executable_path=sys.argv[1], headless=False, args=["--headless=new"])
    page = browser.new_page(viewport={"width": 940, "height": 860})
    page.goto("http://localhost:3111/studio?project=react")
    page.locator("[data-system=ios]").first.click()
    page.locator(".cover").wait_for(state="hidden", timeout=90_000)
    page.locator(".fold").click()
    page.wait_for_timeout(1500)
    studio = "data:image/png;base64," + base64.b64encode(page.locator(".studio").screenshot()).decode()

    cards = {
        "hub": card("Everything for your pywui app", "Plugins, apps and templates for native apps in Python.", wall),
        "studio": card("Write a Python app in your browser", "Run it on a Mac, Windows, Android or iPhone, with nothing to install.", shot(studio).replace("<img", '<img style="width: 540px; top: 70px"')),
        "apps": card("Apps made with pywui", "See what people build in Python, with their source code.", wall),
        "templates": card("Start with the frontend you know", "React, Vue, Svelte, Solid, Preact or none, with Python behind it."),
        "wheels": card("Python packages for phones", "Compiled for Android and iPhones, such as pydantic-core."),
    }
    for slug, name, line in shown:
        cards[slug] = card(name, line, shot(data(f"previews/{slug}.webp", "image/webp")))
    page.set_viewport_size({"width": 1200, "height": 630})
    for name, html in cards.items():
        page.set_content(html)
        page.evaluate("Promise.all([document.fonts.ready, ...[...document.images].map((i) => i.decode())])")
        page.screenshot(path=web / f"public/cards/{name}.jpg", type="jpeg", quality=84)
        print(name, (web / f"public/cards/{name}.jpg").stat().st_size // 1000, "kB")
