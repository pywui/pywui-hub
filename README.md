# Pywui Hub

Plugins, apps and templates for [pywui](https://github.com/pywui/pywui), which makes native apps in Python with a web page. Made with [VeinJs](https://veinjs.vercel.app).

- **Plugins** live on PyPI. The site reads their page there: versions, systems, README, downloads. It knows those that pywui brings, finds new ones named `pywui-…` every day, and takes a name at `/add`.
- **Apps and templates** are added by people with an account, and show once a reviewer has looked at them.
- **Packages for phones** at `/wheels`, and at `/simple/` for installers: an index of compiled wheels for Android and iPhones, such as `pydantic-core`. See below.
- **The studio** at `/studio`: write a pywui app and run it in the browser, on a computer or a phone that is drawn. See below.
- `GET /api/plugins` has the whole list as JSON.

## Run it

```sh
cd web
cp .env.example .env
vein dev
```

`vein test` runs the tests. `ADMIN_EMAIL` and `ADMIN_PASSWORD` make the first reviewer, whose apps show at once and who decides about others at `/review`.

## Publish a wheel for phones

The files are in [the release `wheels` of pywui](https://github.com/pywui/pywui/releases/tag/wheels). Add one there, and the index has it within a quarter of an hour:

```sh
gh release upload wheels -R pywui/pywui some_package-1.0-cp314-cp314-android_24_arm64_v8a.whl
```

Say in the release's text where it comes from and what its license is. Only `.whl` files for Android and iOS are listed, with the SHA-256 that GitHub gives.

## The pages of plugins

The pages of the plugins that pywui brings are in `web/public/readmes/`. `python3 scripts/readmes.py ../pywui` writes them again, from `scripts/readmes/` and pywui's documentation.

## The studio

Nothing runs on the server. Each tab has its own Python, made of WebAssembly, and its own files.

- `web/app/studio/` is what one sees: the editor, the console, and the device with its answers (`device.ts`).
- `web/public/studio/run.html` runs the app. `config.blood` serves it with `Content-Security-Policy: sandbox`, so the code people write has no origin: no cookies, no storage, no requests in someone's name. `run.js` builds the page with esbuild and stands in for Tauri.
- `web/public/studio/worker.js` is the thread of Python, on [Pyodide](https://pyodide.org). `kernel.py` stands in for the compiled module of pywui; the rest of pywui is the real one.

**On a real phone.** The button Phone shows a code for [Pywui Go](https://pywui.vercel.app/guide/android-go) 0.9. A page can't wait for a phone to connect, so this is the one thing that passes through the server: `app/studio/go.ts` makes an archive as `pywui go` does, with the page already built, and `web/go.blood` keeps it for a day and hands it over, along with what the app prints. The phone gets the packages from PyPI itself. `web/public/studio/go.json` is the runner, from pywui-cli; it has to fit the pywui in Pywui Go.

**Installers.** The button Build has GitHub's machines make the app for Windows, macOS, Linux and Android, in a repository of whoever wrote it. `app/studio/build.ts` does it all through GitHub's API; `web/build.blood` adds the key from a cookie and lets only some requests pass. The recipe is `web/public/studio/build.yml`, put into the repository once and theirs from then on. The key of an Android app is made in the browser (`keys.ts`), saved by its owner, and sent sealed to GitHub: this site never has it. It needs a GitHub App: see `STUDIO_APP_ID` in `.env.example`.

Changes are kept in the browser. What the app saves stays until the tab is closed.

After a release of pywui, or to change the version of Pyodide in `worker.js`, run `npm install` in `web/` and `python3 scripts/studio.py ../pywui`: it packs pywui, the packages every app needs, and the projects to start from.

It can't build Vue, Svelte or Solid, start other programs, open sockets, or install packages that have no version for WebAssembly.

## Pictures and films of the examples

`web/public/previews/`: for each example of `catalog.blood`, `NAME.webp` (960 × 600), `NAME-640.webp` for the list, and `NAME.mp4`, H.264 without sound. The list only loads the small pictures; a film is loaded when someone points at it.

## Pictures for shared links

Each page has a card of 1200 × 630 for WhatsApp, Facebook, LinkedIn, X and others. Those in `web/public/cards/` come from `scripts/cards.py`: run it after a change to the examples. The server draws the others, for plugins and for apps that people add (`opengraph_image.bloodx`). They need full addresses, from `web.SITE` in `catalog.blood`: change it with the domain.

## Put it online

Set `DATABASE_URL` (Postgres), `SITE_URL`, `ADMIN_EMAIL`, `ADMIN_PASSWORD`, `CRON_SECRET`, `MAIL_KEY` with `MAIL_FROM` for e-mails, and `GITHUB_ID` with `GITHUB_SECRET` for "Continue with GitHub". In the GitHub repository, set the variable `SITE_URL` and the secret `CRON_SECRET` for the daily search.
