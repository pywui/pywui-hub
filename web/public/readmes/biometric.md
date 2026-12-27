```toml
[plugins.biometric]
```

```python
from pywui import biometric


@commands.command()
async def unlock() -> bool:
    if not await biometric.available():  # no fingerprint, no face, no code
        return True
    return await biometric.authenticate("Open your diary")
```

If the finger is not recognized, the user can use the code of the phone. The result is `False` if they give up.

> **It protects the door, not the files**
>
> It checks who holds the phone. It does not encrypt your data.
