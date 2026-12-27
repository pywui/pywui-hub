When people choose a file or a folder in a [dialog](/plugins/dialog), the app may use it until it closes. With this plugin it may still do so the next time.

There is nothing to call: turn it on together with `fs` and `dialog`.

```toml
[plugins.dialog]
[plugins.fs]
[plugins.persisted-scope]
```

Use it when the page itself reads the files. Python doesn't need it.
