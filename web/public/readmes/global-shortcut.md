Keyboard shortcuts that work while another app is in front.

```ts
import { register, unregister } from "pywui/global-shortcut";

const keys = "CommandOrControl+Shift+K";

await register(keys, (event) => {
  if (event.state === "Pressed") console.log("open the search");
});

await unregister(keys);
```

`register` fails when another app has the keys, so let people change them. On a phone the promise is rejected: check `isDesktop()` from `"pywui"` first.
