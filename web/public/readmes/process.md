Leave the app, or start it again.

```ts
import { exit, relaunch } from "pywui/process";

document.querySelector("#quit")?.addEventListener("click", () => exit(0));
document.querySelector("#restart")?.addEventListener("click", () => relaunch());
```

After an update, `relaunch` starts the new version.
