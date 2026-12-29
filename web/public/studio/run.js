// Where an app runs. config.blood serves this page with `sandbox`: it has no origin, so the code
// people run here can't read the cookies of the site, nor ask it anything in their name.
//
// The studio (app/studio/) sends the project and shows what comes back; the thread of Python is
// worker.js; the page of the app is a frame in this one.
"use strict";

const ESBUILD = "https://unpkg.com/esbuild-wasm@0.28.2/";
const tell = (t, more) => parent.postMessage({ t, ...more }, "*");
let worker, page, setup, builder;
let project = { files: {}, system: "macos", store: {} };
let built = 0;

async function again(work) {
  for (let i = 1; ; i++) {
    try {
      return await work();
    } catch (e) {
      if (i === 5) throw e;
      await new Promise((r) => setTimeout(r, 600 * i));
    }
  }
}

// ── The thread of Python ────────────────────────────────────────────────────────────────────

function startWorker(kept) {
  worker?.terminate();
  // `data:`, as Chrome refuses a module from `blob:` in a page without an origin
  worker = new Worker(`data:text/javascript;charset=utf-8,${encodeURIComponent(setup.worker)}`, { type: "module" });
  worker.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.t === "answer" || m.t === "channel" || m.t === "event" || m.t === "eval") toPage(m);
    if (m.t !== "eval" && m.t !== "answer") tell("python", { m });
    if (m.t === "answer") tell("answered", { id: m.id, error: m.error, reply: m.json?.slice(0, 2000) ?? (m.bytes !== undefined ? `${Math.floor(m.bytes.length * 0.75)} bytes` : undefined) });
  };
  worker.onerror = (e) => tell("python", { m: { t: "broken", text: e.message || "Python stopped" } });
  worker.postMessage({ t: "boot", site: setup.site, zip: setup.zip, source: setup.kernel, kept });
}

// ── The page of the app ─────────────────────────────────────────────────────────────────────

const toPage = (m) => page?.contentWindow?.postMessage(m, "*");

const AGENTS = {
  macos: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15",
  windows: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36 Edg/143.0.0.0",
  linux: "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15",
  android: "Mozilla/5.0 (Linux; Android 16; Pixel 10 Build/BP2A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/143.0.0.0 Mobile Safari/537.36",
  ios: "Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148",
};

/** What Tauri puts in a page before its scripts. Runs in the frame of the app. */
function bridge({ agent, system, store }) {
  const send = (t, more, move) => parent.postMessage({ t, ...more }, "*", move ?? []);
  const define = (on, name, value) => Object.defineProperty(on, name, { configurable: true, get: () => value });
  define(navigator, "userAgent", agent);
  define(navigator, "maxTouchPoints", system === "android" || system === "ios" ? 5 : 0);

  // the bars of a phone take the colour of the page
  let painted = "";
  const paint = () => {
    const of = (el) => el && getComputedStyle(el).backgroundColor;
    const color = [of(document.body), of(document.documentElement)].find((c) => c && !/, 0\)$|transparent/.test(c)) ?? "rgb(255, 255, 255)";
    if (color !== painted) send("paint", { color: (painted = color) });
  };
  addEventListener("load", () => {
    paint();
    new MutationObserver(() => requestAnimationFrame(paint)).observe(document.documentElement, { attributes: true, subtree: true, attributeFilter: ["class", "style", "data-theme"] });
    for (const wait of [200, 800]) setTimeout(paint, wait);
  });

  // a page without an origin has no storage: this one is kept by the studio
  const storage = (kept, save) => {
    const all = new Map(Object.entries(kept));
    const changed = () => save && send("store", { store: Object.fromEntries(all) });
    const api = {
      getItem: (k) => all.get(String(k)) ?? null,
      setItem: (k, v) => (all.set(String(k), String(v)), changed()),
      removeItem: (k) => (all.delete(String(k)), changed()),
      clear: () => (all.clear(), changed()),
      key: (i) => [...all.keys()][i] ?? null,
    };
    return new Proxy(api, {
      get: (_, k) => (k === "length" ? all.size : k in api ? api[k] : typeof k === "string" ? all.get(k) : undefined),
      set: (_, k, v) => (api.setItem(k, v), true),
      deleteProperty: (_, k) => (api.removeItem(k), true),
      ownKeys: () => [...all.keys()],
      getOwnPropertyDescriptor: (_, k) => (all.has(k) ? { value: all.get(k), enumerable: true, configurable: true, writable: true } : undefined),
    });
  };
  define(window, "localStorage", storage(store, true));
  define(window, "sessionStorage", storage({}, false));

  const callbacks = new Map(), waiting = new Map(), listeners = new Map(), sent = new Map();
  let next = Math.floor(Math.random() * 2 ** 31); // an answer to the page before must not pass for one to this page
  const run = (id, value) => callbacks.get(id)?.(value);
  const request = (t, more) => new Promise((resolve, reject) => {
    const id = next++;
    waiting.set(id, { resolve, reject });
    send(t, { id, ...more });
  });
  const hear = (event, payload) => {
    for (const [id, l] of listeners) if (l.event === event) run(l.handler, { event, id, payload });
  };
  const inPage = {
    "plugin:event|listen": ({ event, handler }) => (listeners.set(next, { event, handler }), next++),
    "plugin:event|unlisten": ({ eventId }) => void listeners.delete(eventId),
    "plugin:event|emit": ({ event, payload }) => (hear(event, payload), send("emit", { event, payload: JSON.stringify(payload ?? null) })),
    "plugin:event|emit_to": ({ event, payload }) => (hear(event, payload), send("emit", { event, payload: JSON.stringify(payload ?? null) })),
  };
  window.__TAURI_INTERNALS__ = {
    metadata: { currentWindow: { label: "main" }, currentWebview: { windowLabel: "main", label: "main" } },
    plugins: { path: { sep: system === "windows" ? "\\" : "/", delimiter: system === "windows" ? ";" : ":" } },
    transformCallback(callback, once) {
      const id = next++;
      callbacks.set(id, (value) => (once && callbacks.delete(id), callback?.(value)));
      return id;
    },
    unregisterCallback: (id) => callbacks.delete(id),
    runCallback: run,
    callbacks,
    convertFileSrc: (path) => path,
    async invoke(command, args = {}, options) {
      if (command === "plugin:pywui|pyfunc") {
        const headers = Object.fromEntries(new Headers(options?.headers));
        const body = args instanceof ArrayBuffer ? new Uint8Array(args.slice(0)) : ArrayBuffer.isView(args) ? new Uint8Array(args).slice() : undefined;
        return request("invoke", { command: headers.pyfunc, body, headers });
      }
      if (command in inPage) return inPage[command](args) ?? null;
      return request("native", { command, args: JSON.parse(JSON.stringify(args ?? {})) });
    },
  };
  window.__TAURI_EVENT_PLUGIN_INTERNALS__ = { unregisterListener: (_event, id) => listeners.delete(id) };
  const families = { macos: "macos", windows: "windows", linux: "linux", android: "android", ios: "ios" };
  window.__TAURI_OS_PLUGIN_INTERNALS__ = {
    eol: system === "windows" ? "\r\n" : "\n", platform: families[system], os_type: families[system], version: "26.0.0",
    family: system === "windows" ? "windows" : "unix", arch: system === "windows" || system === "linux" ? "x86_64" : "aarch64", exe_extension: system === "windows" ? "exe" : "",
  };
  window.isTauri = true;
  window.Notification = class {
    static permission = "granted";
    static requestPermission = async () => "granted";
    constructor(title, options) { send("native", { id: 0, command: "plugin:notification|notify", args: { options: { title, body: options?.body } } }); }
  };

  const bytes = (text) => Uint8Array.from(atob(text), (c) => c.charCodeAt(0)).buffer;
  addEventListener("message", ({ data: m, source }) => {
    if (source !== parent) return;
    if (m.t === "answer") {
      const w = waiting.get(m.id);
      waiting.delete(m.id);
      if (m.error !== undefined) w?.reject(m.error);
      else w?.resolve(m.bytes !== undefined ? bytes(m.bytes) : JSON.parse(m.json));
    } else if (m.t === "event") hear(m.event, JSON.parse(m.payload));
    else if (m.t === "channel") {
      const index = sent.get(m.id) ?? 0;
      sent.set(m.id, index + 1);
      run(m.id, { index, id: index, message: m.bytes !== undefined ? bytes(m.bytes) : JSON.parse(m.json) });
    } else if (m.t === "eval") (0, eval)(m.script);
  });

  const show = (v) => {
    if (v instanceof Error) return v.stack?.includes(v.message) ? v.stack : `${v.name}: ${v.message}`;
    if (typeof v === "string") return v;
    try { return JSON.stringify(v) ?? String(v); } catch { return String(v); }
  };
  for (const level of ["log", "info", "warn", "error", "debug"]) {
    const real = console[level];
    console[level] = (...all) => (real.apply(console, all), send("log", { level, text: all.map(show).join(" ").slice(0, 10000) + "\n" }));
  }
  addEventListener("error", (e) => e.message && !e.message.includes("ResizeObserver loop") && send("log", { level: "error", text: `${e.error ? show(e.error) : e.message}\n` }));
  addEventListener("unhandledrejection", (e) => send("log", { level: "error", text: `Uncaught (in promise) ${show(e.reason)}\n` }));
  addEventListener("click", (e) => {
    const a = !e.defaultPrevented && e.target.closest?.("a[href]");
    if (!a) return;
    const href = a.getAttribute("href");
    // the address of this page is about:srcdoc: a link to `#/tasks` would leave it
    if (href.startsWith("#")) (e.preventDefault(), (location.hash = href));
    // a link to a site leaves the app, as in a window of Tauri with the plugin opener
    else if (/^(https?|mailto|tel):/.test(href)) (e.preventDefault(), send("native", { id: 0, command: "plugin:opener|open_url", args: { url: href } }));
    else if (!/^(blob|data|javascript):/.test(href)) (e.preventDefault(), send("log", { level: "warn", text: `There is no page ${href} in the studio: use addresses such as #/tasks.\n` }));
  });
}

// ── Building: what Vite does ────────────────────────────────────────────────────────────────

const LOADERS = { ts: "ts", tsx: "tsx", js: "jsx", jsx: "jsx", mjs: "js", mts: "ts", css: "css", json: "json", txt: "text" };
const MIMES = { svg: "image/svg+xml", png: "image/png", jpg: "image/jpeg", jpeg: "image/jpeg", webp: "image/webp", gif: "image/gif", ico: "image/x-icon", woff2: "font/woff2", mp3: "audio/mpeg", mp4: "video/mp4" };
const dataUrl = (path, file) => `data:${MIMES[path.split(".").pop()] ?? "application/octet-stream"};base64,${typeof file === "string" ? btoa(unescape(encodeURIComponent(file))) : file.b64}`;

function join(folder, path) {
  const out = [];
  for (const part of `${folder}/${path}`.split("/")) part === ".." ? out.pop() : part && part !== "." && out.push(part);
  return out.join("/");
}

function find(files, path) {
  for (const end of ["", ".ts", ".tsx", ".js", ".jsx", ".d.ts", "/index.ts", "/index.tsx", "/index.js", "/index.jsx"]) if (path + end in files && !(end === ".d.ts")) return path + end;
}

/** `react-dom/client`, in the version that package.json asks for, from esm.sh. */
function fromNpm(files, path) {
  let wanted = {};
  try {
    const p = JSON.parse(files["package.json"]);
    wanted = { ...p.devDependencies, ...p.dependencies };
  } catch {}
  const [, name, rest] = path.match(/^((?:@[^/]+\/)?[^/]+)(.*)$/);
  const version = (n) => (wanted[n] && !/[:/]/.test(wanted[n]) ? `@${wanted[n].replace(/\s+/g, "")}` : "");
  const shared = ["react", "react-dom", "preact"].filter((n) => wanted[n]);
  if (shared.includes(name)) return `https://esm.sh/${name}${version(name)}${rest}`;
  return `https://esm.sh/${name}${version(name)}${rest}${shared.length ? `?deps=${shared.map((n) => n + (version(n) || "@latest")).join(",")}` : ""}`;
}

const loaded = new Map();
/** A module of a package. Once it came, it stays for the time of the tab. */
function load(url) {
  if (!loaded.has(url)) {
    const work = again(async () => {
      const res = await fetch(url);
      if (res.status === 404) return { missing: true };
      if (!res.ok) throw new Error(`${new URL(url).host} answered ${res.status}`);
      return { contents: await res.text(), url: res.url, css: res.headers.get("content-type")?.includes("css") };
    }).catch((e) => {
      loaded.delete(url);
      throw e;
    });
    loaded.set(url, work);
  }
  return loaded.get(url);
}

/** `real`: for a phone, where the page has files next to it. Otherwise all of it is in one. */
async function build(files, real = false) {
  builder ??= again(async () => {
    const esbuild = await import(ESBUILD + "esm/browser.min.js");
    await esbuild.initialize({ wasmURL: ESBUILD + "esbuild.wasm" });
    return esbuild;
  }).catch((e) => {
    builder = undefined;
    throw e;
  });
  const esbuild = await builder;
  const html = files["index.html"];
  if (typeof html !== "string") throw new Error("There is no index.html");
  const doc = new DOMParser().parseFromString(html, "text/html");
  const entries = [...doc.querySelectorAll('script[type="module"][src]')].filter((s) => !/^https?:/.test(s.getAttribute("src")));
  const from = entries.map((s) => join("", s.getAttribute("src")));
  entries.forEach((s) => s.remove());
  const shared = Object.keys(files).filter((f) => f.startsWith("public/"));
  const asData = (path) => dataUrl(path, files[`public${path}`]);
  for (const el of doc.querySelectorAll("[src], link[href]")) {
    const name = el.hasAttribute("src") ? "src" : "href";
    if (`public${el.getAttribute(name)}` in files) real || el.setAttribute(name, asData(el.getAttribute(name)));
    else if (el.localName === "link" && el.rel === "stylesheet" && find(files, join("", el.getAttribute(name)))) from.unshift(join("", el.getAttribute(name))), el.remove();
  }
  let jsx = "react";
  try {
    const p = JSON.parse(files["package.json"]);
    if (p.dependencies?.preact) jsx = "preact";
    if (p.dependencies?.["solid-js"]) throw new Error("Solid needs its own compiler, which the studio doesn't have. React, Preact and plain TypeScript work.");
  } catch (e) {
    if (!(e instanceof SyntaxError)) throw e;
    throw new Error(`package.json: ${e.message}`);
  }
  const plugin = {
    name: "project",
    setup(b) {
      b.onResolve({ filter: /.*/ }, ({ path, importer, kind, namespace }) => {
        if (kind === "entry-point") return { path, namespace: "entry" };
        if (namespace === "web" && !path.startsWith("data:")) return { path: new URL(path, importer).href, namespace: "web" };
        if (namespace === "npm") return { path, namespace: "web" };
        if (/^https?:/.test(path) && kind !== "url-token") return { path, namespace: "web" };
        if (/^(https?:|data:|#)/.test(path)) return { path, external: true };
        const [clean, query] = path.split("?");
        const own = clean.startsWith(".") || clean.startsWith("/") || clean.startsWith("@/") || kind === "url-token" || (kind === "import-rule" && find(files, join(importer.split("/").slice(0, -1).join("/"), clean)));
        if (!own) return { path, namespace: "npm" };
        const full = clean.startsWith("@/") ? join("src", clean.slice(2)) : clean.startsWith("/") ? join("", clean) : join(importer.split("/").slice(0, -1).join("/"), clean);
        const found = find(files, full) ?? find(files, `public/${full}`) ?? (full.endsWith(".js") && find(files, full.slice(0, -3)));
        if (!found) return { errors: [{ text: `There is no file ${full}` }] };
        return { path: found, namespace: "project", pluginData: query };
      });
      // the JavaScript of pywui is on this site, other packages come from esm.sh
      b.onLoad({ filter: /.*/, namespace: "npm" }, async ({ path }) => {
        let url = `${setup.site}/studio/js/${path}.js`;
        if (!/^(pywui|@tauri-apps\/)/.test(path) || (await load(url)).missing) url = fromNpm(files, path);
        return { contents: path.endsWith(".css") ? `import ${JSON.stringify(url)};` : `export * from ${JSON.stringify(url)}; import * as all from ${JSON.stringify(url)}; export default all.default;`, loader: "js" };
      });
      b.onLoad({ filter: /.*/, namespace: "web" }, async ({ path }) => {
        try {
          const file = await load(path);
          if (file.missing) return { errors: [{ text: `There is no package at ${path}` }] };
          return { contents: file.contents, loader: file.css ? "css" : "js" };
        } catch (e) {
          return { errors: [{ text: `A package could not be loaded: ${path} (${e.message}). Press Run to try again.` }] };
        }
      });
      b.onLoad({ filter: /.*/, namespace: "entry" }, () => ({ contents: from.map((f) => `import ${JSON.stringify("/" + f)};`).join("\n"), loader: "js" }));
      b.onLoad({ filter: /.*/, namespace: "project" }, ({ path, pluginData: query }) => {
        const file = files[path];
        const kind = path.split(".").pop();
        if (query === "raw") return { contents: file, loader: "text" };
        if (kind === "vue" || kind === "svelte") return { errors: [{ text: "Vue and Svelte need their own compiler, which the studio doesn't have. React, Preact and plain TypeScript work." }] };
        if (query === "url" || !(kind in LOADERS)) return { contents: dataUrl(path, file), loader: "text" };
        let text = file;
        // files of public/ have no address here
        if (!real && kind !== "css" && kind !== "json") for (const f of shared) text = text.replaceAll(`"${f.slice(6)}"`, JSON.stringify(asData(f.slice(6))));
        return { contents: text, loader: LOADERS[kind] };
      });
    },
  };
  const result = await esbuild.build({
    entryPoints: ["app"], bundle: true, write: false, outfile: "app.js", format: "esm", target: "esnext", charset: "utf8", ...(real ? { minify: true } : { sourcemap: "inline", sourcesContent: true }),
    jsx: "automatic", jsxImportSource: jsx, logLevel: "silent", plugins: [plugin],
    define: { "import.meta.env": JSON.stringify({ MODE: real ? "production" : "development", DEV: !real, PROD: real, SSR: false, BASE_URL: "/" }), "import.meta.hot": "undefined", "process.env.NODE_ENV": real ? '"production"' : '"development"' },
  }).catch((e) => {
    if (!e.errors) throw e;
    const lines = e.errors.map(({ text, location: l }) => (l ? `${l.file.replace(/^\w+:/, "")}:${l.line}:${l.column + 1}: ${text}\n    ${l.lineText.trim()}` : text));
    throw new Error(lines.join("\n"));
  });
  const code = (ext) => result.outputFiles.find((f) => f.path.endsWith(ext))?.text ?? "";
  if (real) {
    // files, not scripts in the page: the policy of the app only lets those run
    const link = Object.assign(doc.createElement("link"), { rel: "stylesheet" });
    link.setAttribute("href", "/app.css");
    const module = Object.assign(doc.createElement("script"), { type: "module" });
    module.setAttribute("src", "/app.js");
    doc.head.append(link);
    doc.body.append(module);
    return { "index.html": `<!doctype html>\n${doc.documentElement.outerHTML}`, "app.css": code(".css"), "app.js": code(".js") };
  }
  const css = doc.createElement("style");
  css.textContent = code(".css");
  doc.head.append(css);
  const script = doc.createElement("script");
  script.type = "module";
  script.textContent = code(".js").replace(/<\/(script)/gi, "<\\/$1").replace(/<!--/g, "<\\!--");
  doc.body.append(script);
  return doc;
}

async function show() {
  const mine = ++built;
  tell("building");
  try {
    const doc = await build(project.files);
    if (mine !== built) return;
    const start = doc.createElement("script");
    const { system, store } = project;
    start.textContent = `(${bridge})(${JSON.stringify({ agent: AGENTS[system], system, store }).replace(/</g, "\\u003c")})`;
    doc.head.prepend(start);
    const next = document.createElement("iframe");
    next.title = "The app";
    next.sandbox = "allow-scripts allow-forms allow-modals";
    next.allow = "autoplay; clipboard-write";
    // not `blob:`: Safari and Firefox refuse to follow a link such as #/tasks from there
    next.srcdoc = `<!doctype html>\n${doc.documentElement.outerHTML}`;
    page?.remove();
    page = next;
    document.body.append(next);
    tell("built", {});
  } catch (e) {
    if (mine === built) tell("unbuilt", { text: String(e.message ?? e) });
  }
}

// ── Messages ────────────────────────────────────────────────────────────────────────────────

const fromStudio = {
  setup(m) {
    setup = m;
    project = m.project;
    startWorker(m.kept);
    worker.postMessage({ t: "start", files: project.files, system: project.system });
    show();
  },
  /** `python` and `page`: what changed, and has to start again. */
  update(m) {
    const system = m.project.system !== project.system;
    project = m.project;
    if (m.swap) worker.postMessage({ t: "swap", kept: m.kept });
    if (m.python || m.swap || system) worker.postMessage({ t: "start", files: project.files, system: project.system });
    if (m.page || m.swap || system) show();
  },
  kill(m) {
    startWorker(m.kept);
    if (m.start) worker.postMessage({ t: "start", files: project.files, system: project.system });
  },
  /** The page as files, for a phone. */
  pack: ({ id }) => void build(project.files, true).then((files) => tell("packed", { id, files }), (e) => tell("packed", { id, error: String(e.message ?? e) })),
  python: ({ m }) => worker.postMessage(m),
  toPage: ({ m }) => toPage(m),
  close() {
    built++;
    page?.remove();
    page = undefined;
  },
};

const fromPage = {
  invoke({ id, command, body, headers }) {
    tell("called", { id, command, body: body ? new TextDecoder().decode(body.slice(0, 2000)) : "" });
    worker.postMessage({ t: "invoke", id, command, body, headers });
  },
  emit: ({ event, payload }) => worker.postMessage({ t: "emit", event, payload }),
  native: ({ id, command, args }) => tell("native", { id, command, args }),
  log: ({ level, text }) => tell("log", { level, text }),
  paint: ({ color }) => tell("paint", { color }),
  store({ store }) {
    project.store = store;
    tell("store", { store });
  },
};

addEventListener("message", ({ data, source }) => {
  if (source === parent) fromStudio[data.t]?.(data);
  else if (page && source === page.contentWindow) fromPage[data.t]?.(data);
});
tell("here");
