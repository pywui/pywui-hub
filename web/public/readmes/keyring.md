Not in a file, nor in `localStorage`: in the keychain of the system.

```toml
[plugins.keyring]
```

```python
from pywui import keyring

await keyring.set("token", token)
token = await keyring.get("token")  # None if there is none
await keyring.delete("token")
```

| | Where it is |
|---|---|
| macOS, iPhone | the Keychain |
| Windows | the Credential Manager |
| Linux | the Secret Service (GNOME Keyring, KWallet) |
| Android | a file of your app, encrypted by a key that never leaves the phone |

On a computer, add its package: `uv add "pywui[keyring]"`. On an iPhone, a secret is still there if the user removes the app and installs it
again; on Android it is not.
