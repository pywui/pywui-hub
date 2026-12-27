## Ask the user for a file

```toml
# app.toml
[plugins.files]
```

```python
from pywui import data_dir, files


@commands.command()
async def add_pictures() -> int:
    chosen = await files.pick("image", multiple=True)  # [] if they gave up
    for picture in chosen:
        shutil.move(picture, data_dir() / picture.name)
    return len(chosen)
```

`"image"` and `"video"` open the gallery of a phone, `"any"` (the default) its files. There is no permission to ask: your app only gets
what is chosen. On a phone, the files are copies, in a temporary folder: move the ones to keep. On a computer, they are the files of the user,
where they are: copy them instead.

> **`<input type="file">` works too**
>
> It gives the file to the page, good for a small picture. For a video, prefer `files.pick()`: Python gets a path, and nothing goes through
> the page. On an iPhone, the menu of an `<input>` for pictures also offers *Take Photo*: it needs `[plugins.camera]`, for the sentence that iOS shows.


## Give a file to the user

A report, a picture, an export: `files` puts it where the user looks for it, on every system. It is the same `[plugins.files]`.

```python
from pywui import data_dir, files


@commands.command()
async def export() -> str:
    path = data_dir() / "report.csv"
    path.write_text(report(), "utf-8")
    return await files.save(path, "May.csv")


@commands.command()
async def show(body: str) -> None:
    await files.show(body)  # what `save` returned
```

| | `save()` puts it in | `show()` opens |
|---|---|---|
| Computer | Downloads | the app of the user for this file |
| Android 10 and later | Downloads | the app of the user for this file |
| iPhone | the app **Files**, in the folder of your app | a preview, with a button to share |

A file that is already there is kept: the new one is `May (1).csv`. You can store what `save()` returns, to show the file another day;
`show()` raises `FileNotFoundError` if the user removed it, and refuses the files that `save()` did not make.

To send the file to WhatsApp or Gmail instead: [`device.share(path=...)`](https://pywui.vercel.app/guide/android-hardware#share).
