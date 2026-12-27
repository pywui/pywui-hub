Windows come back where people left them, in the same size. Turning it on is enough.

To save or restore at a moment you choose:

```ts
import { restoreStateCurrent, saveWindowState, StateFlags } from "pywui/window-state";

await saveWindowState(StateFlags.ALL);
await restoreStateCurrent(StateFlags.POSITION | StateFlags.SIZE);
```
