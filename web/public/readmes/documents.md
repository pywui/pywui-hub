A double click on a file, or *Open with* → your app: on macOS, Windows and Linux.


## Say which files

```toml
# app.toml
[plugins.documents]
extensions = ["csv", "coins"]
```

In lowercase, without the dot. Two cases:

- **a common file** (`csv`): your app is in the list of *Open with*. The app that the user has for it stays the usual one, until they choose
  yours;
- **a file of your own** (`coins`): a double click opens your app.


## Get them

```python src-python/my_app/__init__.py
from pathlib import Path

from pywui import AppHandle, Commands, Emitter, documents, run

commands = Commands()


async def open_documents(app_handle: AppHandle) -> None:
    async with documents.opened() as paths:
        async for path in paths:  # also the one that started the app
            Emitter.emit_str(app_handle, "document", path.read_text("utf-8"))


def main() -> int:
    return run(commands, background=[open_documents])
```

`path` is the document of the user, not a copy: keep it, and write there when they save.

When the app runs already, the document comes to it: there is no second window, nor a second process. On Windows and Linux,
`[plugins.single-instance]` is turned on for that.


## Try it

The system learns the files from the **installed** app: build it, install it, then open a file.

On Windows and Linux, a file on the command line works in development too:

```bash
uv run pywui dev -- table.csv
```


## Good to know

- Read it like any file that you did not make: it can be damaged, or made to harm. Never `pickle.load` it.
- The extensions of programs (`exe`, `py`, `sh`...) are refused.
- An `.AppImage` has no installation: use the `.deb` or the `.rpm`.
- On a phone, an app gets a copy of a file that the user shares: `[plugins.share-target]` and
  [`pywui.share_target`](https://pywui.vercel.app/reference/python/pywui.share_target).
