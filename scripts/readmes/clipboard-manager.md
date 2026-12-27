Read and write the clipboard.

```ts
import { readText, writeText } from "pywui/clipboard-manager";

await writeText("Copied from my app");
console.log(await readText());
```

Reading fails when the clipboard has no text, so catch it:

```ts
import { readText } from "pywui/clipboard-manager";

const text = await readText().catch(() => "");
```
