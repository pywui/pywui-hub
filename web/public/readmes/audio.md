`<audio>` in the page is enough for a short sound. For music, a podcast or a book on a phone, use `pywui.audio`: it goes on when the screen is
off or the app is hidden, with the title and the buttons on the lock screen.

```toml
# app.toml
[plugins.audio]
```

```python
from pywui import audio, data_dir
from pywui.audio import Track


@commands.command()
async def listen() -> None:
    await audio.play(
        [
            Track("https://example.com/1.mp3", title="Episode 1", artist="Ada"),
            Track(data_dir() / "2.mp3", title="Episode 2", artist="Ada", artwork=data_dir() / "cover.png"),
        ]
    )
```

A track is a file or an `https://` address; MP3, AAC, FLAC and WAV play on both phones. The next track starts by itself, even when your page sleeps. Give all
of them at once, rather than one after the other.

| | |
|---|---|
| `pause()`, `resume()`, `stop()` | `stop()` also leaves the lock screen |
| `next_track()`, `previous_track()` | the buttons of a headset do it too |
| `seek(90)` | in seconds |
| `set_speed(1.5)` | from 0.25 to 4; the voices keep their tone |
| `state()` | where it is now |

It stops by itself for a phone call, or when the headset is unplugged.


## Show it in the page

```python
from pywui import AppHandle, Emitter, audio, run


async def watch(app_handle: AppHandle) -> None:
    async with audio.changes() as states:
        async for state in states:
            Emitter.emit_str(app_handle, "audio", "playing" if state.playing else "paused")


def main() -> int:
    return run(commands, background=[watch])
```

`changes()` tells you when it plays, pauses, changes track, moves or ends, whoever asked: your page, the lock screen, a headset. It does not
tell you each second: to draw a progress bar, ask `state()` once per second while your page is shown.

A `Playback` has `index`, `playing`, `position`, `duration` (`None` when it is not known, or for a radio), `ended`, and `error` with the
reason when a track cannot be played. After an error, `resume()` tries again.


## Remember where the user was

```python
state = await audio.state()
store.set(app_handle, "audio.json", "place", [state.index, state.position])
...
index, position = store.get(app_handle, "audio.json", "place") or (0, 0)
await audio.play(tracks, index=index, position=position)
```


## Android and iPhone

- **Android**: a notification with the buttons is shown while it plays. If the user swipes the app away, the music goes on; if it was paused, it ends. The
  Google Play Console asks why your app has a *foreground service*: choose *Media playback*. The plugin adds 3 MB to the app.
- **iPhone**: Apple looks at what plays in the background. An app that does not really play something is refused.
- **On a computer**, `audio` raises `MobilePluginError`: use `<audio>` in the page, the app stays open there.

> **New**
>
> It was tested in an Android emulator and in the simulator of the iPhone, that has no lock screen player. [Tell us](https://github.com/pywui/pywui/issues) how it
> goes on your phone.
