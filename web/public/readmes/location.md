```toml
[plugins.location]
```

```python
from pywui import location


@commands.command()
async def where() -> str:
    try:
        here = await location.current()
    except PermissionError:
        raise InvokeException("allow the location in the settings of the phone") from None
    except TimeoutError:
        raise InvokeException("no signal: go near a window") from None
    return f"{here.latitude}, {here.longitude} (within {here.accuracy:.0f} m)"
```

The first time, Android asks the user, who may also give an approximate place. To follow a move:

```python
async with location.watch(meters=10) as positions:  # each time it moves by 10 m
    async for position in positions:
        print(position.latitude, position.longitude, position.speed)
```

To go on when the app is closed, put this loop in a [service](https://pywui.vercel.app/guide/android-background#a-service), with
`service_type = "location"`.

On an emulator, you choose the place: click the **...** of its bar, then **Location**.
