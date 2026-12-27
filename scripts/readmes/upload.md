Send and receive big files, and show how far it is.

```ts
import { download, upload } from "pywui/upload";

await upload("https://example.com/files", "/Users/ada/film.mp4", ({ progressTotal, total }) => {
  console.log(`${Math.round((progressTotal / total) * 100)} %`);
});

await download("https://example.com/film.mp4", "/Users/ada/film.mp4", ({ progressTotal, total }) => {
  console.log(progressTotal, total);
});
```

The file goes straight from the disk to the network, so its size doesn't matter to the page.
