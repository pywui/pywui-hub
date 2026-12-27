What the app runs on.

```ts
import { arch, locale, platform, version } from "pywui/os";

console.log(platform()); // "macos", "windows", "linux", "android" or "ios"
console.log(version(), arch());
console.log(await locale()); // "fr-FR"
```

To choose between a computer and a phone, `isMobile()` from `"pywui"` needs no plugin.
