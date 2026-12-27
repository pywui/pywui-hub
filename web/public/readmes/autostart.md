Start the app when the computer starts. Ask first: people like to choose this.

```ts
import { disable, enable, isEnabled } from "pywui/autostart";

const box = document.querySelector<HTMLInputElement>("#autostart");
if (box) {
  box.checked = await isEnabled();
  box.addEventListener("change", () => (box.checked ? enable() : disable()));
}
```
