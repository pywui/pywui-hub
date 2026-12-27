```toml
[plugins.microphone]
reason = "To record your voice notes."  # for an iPhone
```

```python
from pywui import data_dir, microphone


@commands.command()
async def record() -> None:
    try:
        await microphone.start(data_dir() / "note.m4a")
    except PermissionError:
        raise InvokeException("allow the microphone in the settings of the phone") from None


@commands.command()
async def stop() -> float:
    return await microphone.stop()  # the length, in seconds
```

While it records, `await microphone.level()` says how loud it is, from 0 to 1: draw it, so that the user sees that they are heard. To go on
when the app is hidden, start a [service](https://pywui.vercel.app/guide/android-background#a-service) first, with `service_type = "microphone"`.
