Ask for a file, or ask a question, with the windows of the system.

## Choose a file

```ts
import { open, save } from "pywui/dialog";

const picture = await open({
  title: "Choose a picture",
  filters: [{ name: "Pictures", extensions: ["png", "jpg"] }],
});
if (picture) console.log(picture); // its path; null when the person cancels

const target = await save({ defaultPath: "report.csv" });
```

`multiple: true` lets people choose several files, and `directory: true` a folder.

## Say or ask something

```ts
import { ask, message } from "pywui/dialog";

await message("Your report is saved.", { title: "Done", kind: "info" });

const sure = await ask("This can't be undone.", { title: "Delete the note?", kind: "warning" });
if (sure) console.log("deleted");
```

## From Python

```python
from pywui import AppHandle, Commands
from pywui.plugins.dialog import DialogExt

commands = Commands()


@commands.command()
async def choose(app_handle: AppHandle) -> None:
    DialogExt.file(app_handle).pick_file(lambda path: print(path))
```
