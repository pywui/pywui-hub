```toml
[plugins.camera]
```

It opens the camera app of the phone, then gives you the picture. There is no permission to ask.

```python
from pywui import camera, data_dir


@commands.command()
async def photo() -> bytes:
    """Take a picture, and give it to the page."""
    path = data_dir() / "photo.jpg"
    if not await camera.take_picture(path):  # the user pressed Back
        raise InvokeException("no picture")
    return path.read_bytes()
```

```ts
const picture = await api.photo();
const image = document.createElement("img");
image.src = URL.createObjectURL(new Blob([picture], { type: "image/jpeg" }));
image.style.width = "100%";
document.body.append(image);
```

`camera.record_video(path)` does the same for a video, in MP4.

> **The picture is very big**
>
> A phone makes pictures of several MB. Make it smaller before you show or send it, with
> [Pillow](https://pillow.readthedocs.io) (`uv add pillow`):
>
> ```python
> from PIL import Image, ImageOps
>
> with Image.open(path) as picture:
>     picture = ImageOps.exif_transpose(picture)  # upright
>     picture.thumbnail((1200, 1200))
>     picture.save(path)
> ```
