When your app fails on the computer or the phone of someone else, you were not there. This plugin keeps what you
need to understand: the error, where it is in the code, the version of the app, the system.

New projects have it. In an older one:

```toml
# app.toml
[plugins.reports]
```

```ts
// where the page starts
import { watchErrors } from "pywui/reports";

watchErrors();
```

It needs `pywui` 0.10.1.


## What it keeps

| Error | Where it comes from |
| --- | --- |
| `python` | a command, a background task, a thread, and all that you log with `logger.exception(...)` |
| `page` | an error of the page, or a promise, that nothing catches |
| `crash` | the app stopped at once, native code included. Found at the **next start**; on computers only |

The same error again adds to its `count`: a loop that fails does not fill the disk. The last 20 reports stay
(`keep = 50` under `[plugins.reports]` for more).

An error that you handle, but want to know about:

```python
from pywui import reports

try:
    await sync()
except OSError as error:
    reports.capture(error)
```


## Where they are

One small JSON file for each, in `reports/` of the log folder of the app:

| System | Folder |
| --- | --- |
| macOS | `~/Library/Logs/<identifier>/reports/` |
| Windows | `%LOCALAPPDATA%\<identifier>\logs\reports\` |
| Linux | `~/.local/share/<identifier>/logs/reports/` |

In `pywui dev`, they go to `reports-dev/`: your own errors are not mixed with those of the installed app.


## Show them, or send them

**Pywui sends nothing.** A report can hold private data: a message such as `no file "taxes-2026.pdf"`. The home folder
is replaced by `~`, but the rest is what your code wrote. So ask first.

The simplest is a button "Copy the report" in the settings, for an email:

```ts
import { savedReports } from "pywui/reports";

async function copyReport() {
  const [last] = await savedReports();
  if (last) await navigator.clipboard.writeText(JSON.stringify(last, null, 2));
}
```

To send them to your server, once the user agrees:

```python
import json
from urllib.request import Request, urlopen

from pywui import reports


@commands.command()
def send_reports() -> int:
    """The page calls it after the user says yes."""
    found = reports.saved()
    for report in found:
        body = report.model_dump_json().encode()
        headers = {"Content-Type": "application/json"}
        urlopen(Request("https://example.com/reports", body, headers), timeout=10).close()
    reports.clear()  # only if all of them are sent: an error stops before
    return len(found)
```

It is a `def`, not an `async def`: Pywui runs it in a thread, and the app does not freeze.


## Read one

```json
{
  "kind": "python",
  "error": "KeyError: 'no such glass'",
  "trace": "Traceback (most recent call last): ...",
  "log": ["WARNING water: the file is old"],
  "count": 2,
  "app": "Water",
  "app_version": "1.2.0",
  "pywui": "0.10.1",
  "python": "3.14.2",
  "system": "macOS-26.4-arm64"
}
```

- **`trace`**: read it from the end. The last line of your own code is usually the one.
- **`log`**: the last lines before the error.
- An installed app has no source files: the trace has the names of the functions and the numbers of the lines, without
  the text. Keep the code of each version that you publish (a git tag).
