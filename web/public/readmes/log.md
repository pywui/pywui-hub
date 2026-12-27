One log file for Python and the page, which starts over when it gets big.

```toml
[plugins.log]
level = "INFO"
```

## From Python

There is nothing new to learn:

```python
import logging

log = logging.getLogger(__name__)
log.info("Saved %d notes", 3)
```

## From the page

```ts
import { pyInvoke } from "pywui";

await pyInvoke("log:write", { message: "The page is ready", level: "INFO" });
const last = await pyInvoke<string[]>("log:tail", { lines: 50 });
console.log(last.join("\n"));
```

The file is `app.log`, in the system's folder for logs: `~/Library/Logs/<identifier>/` on macOS.
