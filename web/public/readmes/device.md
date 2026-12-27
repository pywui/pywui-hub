```toml
[plugins.device]
```

```python
from pywui import device

await device.vibrate(50)  # milliseconds
await device.torch(True)  # the flashlight; False to turn it off
await device.keep_awake(True)  # the screen stays on, for a recipe or a map

battery = await device.battery()
if battery:  # None on a computer
    print(battery.level, battery.charging)  # 0.8, False

print(await device.network())  # "wifi", "cellular", "other", or None without internet

info = await device.info()
print(info.model, info.system, info.version)  # "Google Pixel 6", "Android", "17"
```

## Share

Android's sheet opens, and the user chooses WhatsApp, Gmail...

```python
await device.share("Look at this!")  # a text
await device.share(path=photo)  # a file
```
