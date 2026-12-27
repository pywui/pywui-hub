```toml
[plugins.scanner]
reason = "To scan the code of a product."  # for an iPhone
```

```python
from pywui import scanner


@commands.command()
async def product() -> str | None:
    try:
        code = await scanner.scan("The code is on the back of the box", kinds=["ean13", "ean8"])
    except PermissionError:
        raise InvokeException("allow the camera in the settings of the phone") from None
    return code and code.text  # None: the user closed the camera
```

It opens the camera over the whole screen, until a code is read. Without `kinds`, it reads them all: `qr`, `aztec`, `datamatrix`, `pdf417`,
`ean13`, `ean8`, `upce`, `code39`, `code93`, `code128` and `itf`. `code.kind` says which one it was.

> **A code comes from a stranger**
>
> Anyone can print a QR code. Look at its text before you open an address, and never run it.
