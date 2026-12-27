Read and write files from the page, in the folders you allow.

```ts
import { BaseDirectory, exists, mkdir, readTextFile, writeTextFile } from "pywui/fs";

const here = { baseDir: BaseDirectory.AppData };

if (!(await exists("notes", here))) await mkdir("notes", { ...here, recursive: true });
await writeTextFile("notes/first.txt", "Hello", here);
console.log(await readTextFile("notes/first.txt", here));
```

`readFile` and `writeFile` do the same with bytes, and `readDir` lists a folder.

## Allow more folders

By default the page reaches the app's own folders. Name others in `capabilities/default.toml`:

```toml
[[permissions]]
identifier = "fs:allow-read-text-file"
allow = [{ path = "$DOCUMENT/**" }]
```

When the work is more than a read or a write, do it in a Python command: Python has the whole standard library, and needs no permission here.
