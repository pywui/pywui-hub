Open links and files with the app that people chose for them.

```ts
import { openPath, openUrl, revealItemInDir } from "pywui/opener";

await openUrl("https://pywui.vercel.app"); // in the browser
await openPath("/Users/ada/report.pdf"); // in the PDF reader
await revealItemInDir("/Users/ada/report.pdf"); // in the Finder or the Explorer
```

An ordinary link would replace your app's page. Use `openUrl` for every address outside of it.
