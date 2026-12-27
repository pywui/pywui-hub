Run other programs from the page. Only those you name can run, with the arguments you allow.

```toml
# capabilities/default.toml
[[permissions]]
identifier = "shell:allow-execute"
allow = [{ name = "git-status", cmd = "git", args = ["status", "--short"] }]
```

```ts
import { Command } from "pywui/shell";

const done = await Command.create("git-status", ["status", "--short"]).execute();
console.log(done.code, done.stdout);
```

In Python, `asyncio.create_subprocess_exec` needs neither the plugin nor a permission. Prefer it when the arguments come from people, and check them first.
