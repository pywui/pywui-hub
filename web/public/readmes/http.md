HTTP requests from the page that aren't stopped by CORS. `fetch` works like the one of the browser.

```ts
import { fetch } from "pywui/http";

const answer = await fetch("https://api.github.com/repos/pywui/pywui");
const repo = (await answer.json()) as { stargazers_count: number };
console.log(repo.stargazers_count);
```

## Allow the address

The page reaches only the sites you name in `capabilities/default.toml`:

```toml
[[permissions]]
identifier = "http:default"
allow = [{ url = "https://api.github.com/*" }]
```

For a request with a secret key, use a Python command instead: what is in the page can be read by anyone who has the app.
