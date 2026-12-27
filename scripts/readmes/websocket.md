A WebSocket that the rules of the browser don't limit.

```ts
import WebSocket from "pywui/websocket";

const socket = await WebSocket.connect("wss://example.com/live");
const stop = socket.addListener((message) => console.log(message));

await socket.send("Hello");

stop();
await socket.disconnect();
```
