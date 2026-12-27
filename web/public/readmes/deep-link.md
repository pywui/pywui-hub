## Open the app from a link

Choose a name that nobody else has, in lowercase, without a digit (Ubuntu 22.04 and Debian 12 do not open `app2://...`):

```toml
# app.toml
[plugins.deep-link]
schemes = ["my-app"]
```

```python
from pywui import AppHandle, Commands, Emitter, links, run

commands = Commands()


async def open_links(app_handle: AppHandle) -> None:
    async with links.opened() as urls:
        async for url in urls:  # also the one that started the app
            Emitter.emit_str(app_handle, "link", url)


def main() -> int:
    return run(commands, background=[open_links])
```

```ts
import { listen } from "pywui";

listen<string>("link", (event) => show(new URL(event.payload)));
```

It works on computers and phones. Your app says its links to the system when it is **installed**, so on a computer, `pywui dev` does not
get them: build the app, install it, then try.

| | To try a link |
|---|---|
| macOS (the app in *Applications*) | `open "my-app://order/42"` |
| Linux | `xdg-open "my-app://order/42"` |
| Windows | `start my-app://order/42` |
| Android | `adb shell am start -a android.intent.action.VIEW -d "my-app://order/42"` |
| iPhone simulator | `xcrun simctl openurl booted "my-app://order/42"` |

An `.AppImage` has no installation: Linux only knows its links with a tool like AppImageLauncher. The `.deb` and the `.rpm` have no such problem.

On Windows and Linux, a link starts the program again. Pywui gives it to the window that is open: `[plugins.single-instance]` is turned on for you.

Windows adds a `/` to a link without a path: `my-app://order?id=42` comes as `my-app://order/?id=42`. Write `my-app://order/42`, or read it with
`urllib.parse.urlsplit`, not by comparing texts.

> **Anyone can make a link**
>
> A link is like a message from a stranger. Check what is in it, and ask the user before anything that pays, sends or removes.


## Sign in with a web site

Open the page of the site in the browser of the user, not in your app: they see the address, and are often signed in already. The site
then opens your link, with a code to exchange for a token.

```python
import base64
import hashlib
import secrets
from urllib.parse import parse_qs, urlencode, urlsplit

import httpx
from pywui import AppHandle, Commands, keyring, links, run

SITE = "https://accounts.example.com"
CLIENT = "the-id-of-your-app"  # not a secret
BACK = "my-app://signed-in"

commands = Commands()
waiting: dict[str, str] = {}


@commands.command()
async def sign_in() -> str:
    """The address to open."""
    state, verifier = secrets.token_urlsafe(), secrets.token_urlsafe(64)
    waiting[state] = verifier
    digest = hashlib.sha256(verifier.encode()).digest()
    query = {
        "response_type": "code",
        "client_id": CLIENT,
        "redirect_uri": BACK,
        "state": state,
        "code_challenge": base64.urlsafe_b64encode(digest).rstrip(b"=").decode(),
        "code_challenge_method": "S256",
    }
    return f"{SITE}/authorize?{urlencode(query)}"


async def come_back(_app: AppHandle) -> None:
    async with links.opened() as urls:
        async for url in urls:
            values = {k: v[0] for k, v in parse_qs(urlsplit(url).query).items()}
            verifier = waiting.pop(values.get("state", ""), None)
            if verifier is None:
                continue  # we did not ask for it
            data = {
                "grant_type": "authorization_code",
                "client_id": CLIENT,
                "code": values.get("code", ""),
                "redirect_uri": BACK,
                "code_verifier": verifier,
            }
            async with httpx.AsyncClient() as http:
                answer = (await http.post(f"{SITE}/token", data=data)).raise_for_status()
            await keyring.set("token", answer.json()["access_token"])


def main() -> int:
    return run(commands, background=[come_back])
```

```ts
import { openUrl } from "pywui/opener";
import * as api from "./client/apiClient";

button.onclick = async () => openUrl(await api.signIn());
```

It is OAuth with *PKCE*, that most sites know: another app that steals the link cannot use the code. The addresses and the names of the
fields are in the documentation of the site. It needs `[plugins.opener]` and `[plugins.keyring]`.

> **Google**
>
> Google refuses links like `my-app://` for the apps of a computer: listen on `http://127.0.0.1` there, as its documentation says.
