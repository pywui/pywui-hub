Your app can update itself: it downloads the new version, checks its signature and
installs it. The `updater` plugin does the work; `pywui` creates the keys, signs
the updates and writes the manifest your server hosts.


## 1. Create a signing key

```bash
uv run pywui signer generate
```

It writes `~/.pywui/<project>.key` (secret, encrypted with the password you
choose) and `<project>.key.pub`, and prints the configuration below.

> **Keep the secret key safe**
>
> Installed apps only accept updates signed with it. If you lose it, you can't ship
> updates to them anymore; if it leaks, anyone can.


## 2. Configure the app

```toml src-python/my_app/app.toml
[plugins.updater]
pubkey = "dW50cnVzdGVkIGNvbW1lbnQ6IG1pbmlzaWduIHB1YmxpYyBrZXk6..."
endpoints = ["https://github.com/me/my-app/releases/latest/download/latest.json"]

[bundle]
createUpdaterArtifacts = true
```

```toml pyproject.toml
[tool.pywui]
updater-url = "https://github.com/me/my-app/releases/latest/download"
```

`endpoints` may contain `{{target}}` (e.g. `darwin-aarch64`), `{{arch}}` and
`{{current_version}}` to serve a different manifest per platform or version.

Enable the plugins: `uv run pywui add updater` (and `add process` to restart the
app after an update).


## 3. Check for updates in the app

```ts
import { checkForUpdate } from "pywui/updater";

const update = await checkForUpdate(); // null: up to date, offline or no release yet
if (update && confirm(`Install version ${update.version}?\n\n${update.notes ?? ""}`)) {
  // downloads, checks the signature, installs, then restarts the app
  await update.install((percent) => console.log(`${percent ?? "?"} %`));
}
```

Or download in the background while the user works, and offer a restart when it is
ready (the Video Downloader example does this):

```ts
const update = await checkForUpdate();
if (update) {
  await update.download(); // no restart yet
  showBanner(`Version ${update.version} is ready`, update.notes, () => update.restart());
}
```

`update.restart()` installs what `download()` fetched and restarts the app. For full
control, `check()` from the same module gives the underlying update object.


## 4. Build and publish

```bash
export PYWUI_SIGNING_PRIVATE_KEY=~/.pywui/my-app.key   # or the key itself
export PYWUI_SIGNING_PRIVATE_KEY_PASSWORD=...
export PYWUI_UPDATER_NOTES="What's new in this version"        # optional
uv run pywui build
```

The release notes (`update.notes`) are `PYWUI_UPDATER_NOTES` when set, otherwise
the version's section of the project's `CHANGELOG.md` (`## [1.2.0]`, as in
[Keep a Changelog](https://keepachangelog.com)).

Besides the bundles, `target/bundle/` then holds the signed update payload and
`latest.json`:

| OS | Update payload |
|---|---|
| macOS | `macos/My App.app.tar.gz` (+ `.sig`) |
| Linux | `appimage/my-app_1.0.0_x86_64.AppImage` (+ `.sig`); the `.deb` too, as `linux-x86_64-deb` |
| Windows | `nsis/My App_1.0.0_x64-setup.exe` (+ `.sig`) |

```json target/bundle/latest.json
{
  "version": "1.0.0",
  "notes": "What's new in this version",
  "pub_date": "2026-12-22T17:52:03+00:00",
  "platforms": {
    "darwin-aarch64": {
      "signature": "dW50cnVzdGVkIGNvbW1lbnQ6IHNpZ25hdHVyZSBmcm9t...",
      "url": "https://github.com/me/my-app/releases/latest/download/My%20App.app.tar.gz"
    }
  }
}
```

Each OS writes its own platform. [`pywui ci`](https://pywui.vercel.app/distribute/../guide/ci) does all this on GitHub or GitLab: it builds on
each system, and makes a release with the payloads and one `latest.json`. If you build by yourself on several
machines, `pywui ci collect BUILT OUT` puts together what is in `BUILT/<system>/`.

`checkForUpdate()` asks for the file that fits the way the app was installed:

| Installed with | Updated by |
|---|---|
| the `.dmg` of macOS, the `-setup.exe` of Windows, the AppImage | itself |
| the `.deb` | itself, with the `.deb`: Linux asks for the password of the user |
| the `.rpm`, the `.msi` | not itself (`null`): the package manager, or the IT department |
| Google Play, the App Store | not itself (`null`): the store |

An update keeps the data of the app, and the folder that the user chose on Windows. An app that a file does not fit, or whose
signature is wrong, stays as it is.

Apps compare `version` with their own (`version` of `app.toml`) and update when it is
newer.


## Sign a file by hand

```bash
uv run pywui signer sign my-file.tar.gz -k ~/.pywui/my-app.key
```

Keys from other minisign-compatible tools work as well.
