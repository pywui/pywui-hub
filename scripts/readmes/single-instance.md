Starting the app a second time brings the first one to the front, instead of opening another. Turning it on is enough.

The running app also hears how it was started, which helps to open a file:

```ts
import { listen } from "pywui";

await listen<{ args: string[]; cwd: string }>("second-instance", (event) => {
  console.log("opened again with", event.payload.args);
});
```
