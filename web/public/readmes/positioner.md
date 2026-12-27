Put a window in a corner, in the middle, or beside the tray icon.

```ts
import { moveWindow, Position } from "pywui/positioner";

await moveWindow(Position.TopRight);
await moveWindow(Position.BottomCenter);
```

A small window for quick notes at the top right, for instance.
