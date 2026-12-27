The user is looking at a picture, touches **Share**, and chooses your app:

```toml
# app.toml
[plugins.share-target]
accept = ["image", "text"]  # some of: image, video, audio, pdf, text, any
```

```python
from pywui import AppHandle, Emitter, data_dir, run, share_target


async def shared(app_handle: AppHandle) -> None:
    async with share_target.received() as items:
        async for item in items:  # also the one that started the app
            for file in item.files:
                shutil.move(file, data_dir() / file.name)
            if item.text:  # a text, or the address of a web page
                Emitter.emit_str(app_handle, "shared", item.text)


def main() -> int:
    return run(commands, background=[shared])
```

| | Android | iPhone |
|---|---|---|
| Pictures and files | yes, several at once | yes |
| Text and web pages | yes | no: Apple wants a second program in the app for them |

The files are copies, in a temporary folder: move the ones to keep. They come from another app, so check them as you check any file that you did
not make. On a computer there is no share sheet, and nothing comes.

Android and iOS read the list when the app is installed: after a change, build it again.
