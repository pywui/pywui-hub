```toml
[plugins.sensors]
```

```python
from pywui import sensors

async with sensors.watch("accelerometer", rate=30) as values:  # 30 times per second
    async for x, y, z in values:
        if abs(x) + abs(y) + abs(z) > 30:
            print("shaken!")
```

| Name | Gives |
| --- | --- |
| `accelerometer` | the moves, with the gravity (x, y, z in m/s²) |
| `gravity` | where the ground is (x, y, z in m/s²) |
| `gyroscope` | the rotations (x, y, z in radians per second) |
| `magnetometer` | the magnetic field, for a compass (x, y, z in µT) |
| `light` | the light around (lux) |
| `pressure` | the pressure of the air (hPa) |
| `proximity` | something near the screen (cm) |

`await sensors.available()` gives those of the phone. For `light`, `pressure` and `proximity`, only the first number has a
meaning. The sensors pause when the app is not on the screen.

Such a loop never ends: run it next to the commands, with `run(commands, background=[...])`, and send the values to the page
with `Emitter`, like [here](https://pywui.vercel.app/guide/android-notifications#buttons-and-what-the-user-touched).
