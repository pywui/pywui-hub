Android stops an app that is not on the screen, to save the battery. Its loops and its downloads stop too. There are
two ways to go on:

| You want | Use | For example |
| --- | --- | --- |
| To do something **now**, until it is finished | [a service](https://pywui.vercel.app/guide/android-background#a-service) | record a walk, download, play music |
| To do something **from time to time** | [a periodic task](https://pywui.vercel.app/guide/android-background#every-hour-every-day) | a reminder, a synchronization |

```toml
# app.toml
[plugins.background]
[plugins.notification]
```

```python
from pywui import background
```


## Every hour, every day

Let us remind the user of [Water](https://pywui.vercel.app/guide/android-first-app) to drink:

```python
from datetime import datetime

from pywui import background, notifications


@background.every(hours=1)
async def reminder() -> None:
    if 8 <= datetime.now().hour < 21:
        await notifications.show("Water", "Time for a glass?", channel="Reminders")


@commands.command()
async def remind(body: bool) -> None:
    """Called by the page: turn the reminder on or off."""
    if body:
        await notifications.request_permission()
        await reminder.schedule()
    else:
        await reminder.cancel()
```

In the page:

```ts
await api.remind(true);
```

- `@background.every(...)` only **declares** the task. `schedule()` starts it, once: it goes on after the app is
  closed, and after the phone restarts.
- Android chooses the exact moment, to do the work of several apps together. The shortest interval is 15 minutes.
- **The less the user opens your app, the less often it runs.** An app of every day keeps about 15 minutes. After some hours or days without
  being opened, Android waits longer, up to one time a day; the battery saver stops the tasks until the phone is charged. Nothing is lost: the
  task runs later. For an exact hour, plan a [notification](https://pywui.vercel.app/guide/android-notifications); for work that must not stop, use a service.
- `days=1`, `minutes=30`, `network=True` (only with internet) and `charging=True` (only on the charger) exist too.

> **Do not wait an hour to test it**
>
> With a phone or an emulator connected, run the task at once. Give your identifier, and the number that the first command
> shows after the `/`:
>
> ```sh
> adb shell dumpsys jobscheduler | grep com.example.water
> adb shell cmd jobscheduler run -f com.example.water NUMBER
> ```
>
> `adb` is in the `platform-tools` folder of the SDK, whose path is given by `pywui info`.


## A service

A service runs until its function ends. Android shows a notification during all this time: the user knows that your
app works, and can come back to it.

```python
@background.service(title="Your walk", text="Starting...")
async def walk(name: str) -> None:
    seconds = 0
    while True:
        await asyncio.sleep(1)
        seconds += 1
        background.update(text=f"{name}: {seconds} s")  # changes its notification


@commands.command()
async def start_walk() -> None:
    await walk.start(name="Sunday")


@commands.command()
async def stop_walk() -> None:
    await walk.stop()


@commands.command()
async def is_walking() -> bool:
    return await walk.running()
```

- `start()` gives its arguments to the function. Call it while the app is open: Android refuses a service that starts
  from the background.
- `stop()` cancels the function. Use `try: ... finally:` to finish cleanly.
- `background.update(text=..., progress=0.5)` changes its notification.


## They do not share your variables

This is the one thing to understand. A service and a periodic task run in **another Python**, next to the app: that is
why they survive it. A variable changed in one does not change in the other.

**To keep something**, write it in a file or in a database. `data_dir()` is the same folder for both:

```python
import json

from pywui import data_dir


def save(steps: int) -> None:
    (data_dir() / "steps.json").write_text(json.dumps(steps))


def load() -> int:
    file = data_dir() / "steps.json"
    return json.loads(file.read_text()) if file.exists() else 0
```

**To tell the app something** while it is open, send a message:

```python
@background.service(title="Your walk")
async def walk() -> None:
    for seconds in range(3600):
        background.send(seconds)
        await asyncio.sleep(1)


async def listen_walk(app_handle: AppHandle) -> None:
    async with background.messages() as messages:
        async for seconds in messages:
            Emitter.emit_str(app_handle, "walk", str(seconds))


def main() -> int:
    return run(commands, background=[listen_walk])
```

```ts
import { listen } from "pywui";

listen<number>("walk", (event) => {
  document.title = `${event.payload} s`;
});
```

If the app is closed, the message is lost: save what matters in a file.


## Say what the service is for

Android wants to know. By default, it is `dataSync`: a download, a synchronization. Otherwise, say it:

```toml
[plugins.background]
service_type = "location"
```

| Your service | `service_type` | Ask the user first |
| --- | --- | --- |
| downloads, synchronizes, computes | `dataSync` (6 hours a day at most since Android 15) | |
| follows a walk with the GPS | `location` | `await location.request_permission()` |
| plays music | `mediaPlayback` | |
| records the sound | `microphone` | |
| talks to a Bluetooth device | `connectedDevice` | |

Google Play asks you to explain this choice when you publish.


## It stops by itself?

Some brands (Xiaomi, Huawei, Oppo, Vivo, Samsung...) stop the apps in the background, whatever Android says. The user must
allow yours: **Settings → Apps → your app → Battery → Unrestricted**. <https://dontkillmyapp.com> explains it for each
brand.


## On a computer

The same code runs inside the app, as long as it is open.


## On an iPhone

iOS lets the apps do very little once they are closed. The same code works, with these limits:

| | What happens |
| --- | --- |
| [A service](https://pywui.vercel.app/guide/android-background#a-service) | goes on about 30 seconds after the user leaves the app, then iOS freezes it. It goes on again when the app is opened |
| with `service_type = "location"` | goes on as long as it reads the [location](https://pywui.vercel.app/guide/android-hardware#location) |
| with `service_type = "mediaPlayback"` | goes on as long as it plays a sound |
| [A periodic task](https://pywui.vercel.app/guide/android-background#every-hour-every-day) | iOS chooses when: often once or twice a day, at night, if the app is used often. One that is late runs when the app is opened |

If the user closes the app from the list of the apps, nothing runs until they open it again.

- There is no notification for a service, and no other process: your variables are the ones of the app. For Android,
  write your code as if they were not.
- To warn the user at a precise time, plan [a notification](https://pywui.vercel.app/guide/android-notifications#later): it always comes.
- For what comes from a server, iOS wants push notifications, that Pywui does not have yet.
