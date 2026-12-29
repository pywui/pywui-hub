// The thread of Python. It knows neither the page nor the site: run.html, which starts it, has no origin.
const PYODIDE = "314.0.8";
const CORE = `https://unpkg.com/pyodide@${PYODIDE}/`;
const MORE = `https://cdn.jsdelivr.net/pyodide/v${PYODIDE}/full/`; // numpy, pillow...
// The packages this site has itself; scripts/studio.py writes the list.
const HERE = ["annotated_types-0.7.0-py3-none-any.whl", "anyio-4.13.0-py3-none-any.whl", "micropip-0.11.1-py3-none-any.whl", "pillow-12.2.0-cp314-cp314-pyemscripten_2026_0_wasm32.whl", "pydantic-2.12.5-py3-none-any.whl", "pydantic_core-2.41.5-cp314-cp314-pyemscripten_2026_0_wasm32.whl", "sniffio-1.3.1-py3-none-any.whl", "typing_extensions-4.15.0-py3-none-any.whl", "typing_inspection-0.4.2-py3-none-any.whl", "tzdata-2025.3-py2.py3-none-any.whl"];
const say = (t, more) => postMessage(JSON.stringify({ t, ...more }));
const asked = new Map();
let kernel;
let last = 0;
let queue = Promise.resolve();

/** A network that fails for a moment isn't the end. */
async function again(work) {
  for (let i = 1; ; i++) {
    try {
      return await work();
    } catch (e) {
      if (i === 4) throw new Error(`It could not be loaded. Is the network there? (${e.message ?? e})`);
      await new Promise((r) => setTimeout(r, 700 * i));
    }
  }
}

/** The packages every app needs come from this site; the others from Pyodide's, or through this one. */
function shortcut(site) {
  const real = self.fetch;
  self.fetch = (what, options) => {
    const url = String(what.url ?? what);
    if (!url.startsWith(MORE)) return real(what, options);
    const file = url.slice(MORE.length);
    const places = HERE.includes(file) ? [`${site}/studio/wheels/${file}`] : [url, `${site}/api/pyodide/${PYODIDE}/${file}`];
    let turn = 0;
    return again(async () => {
      // The version is in the name, so a kept file is good. Asking whether it changed breaks Safari:
      // it checks the fingerprint against the empty answer 304.
      const cache = turn === 0 ? "force-cache" : "reload";
      const res = await real(places[turn++ % places.length], { ...options, cache });
      if (!res.ok) throw new Error(`${file}: ${res.status}`);
      return res;
    });
  };
}

async function boot({ site, zip, source, kept }) {
  shortcut(site);
  say("status", { text: "Loading Python" });
  const { loadPyodide } = await again(() => import(CORE + "pyodide.mjs"));
  const print = (level) => (text) => say("log", { level, text: text + "\n" });
  const py = await again(() => loadPyodide({ indexURL: CORE, packageBaseUrl: MORE, stdout: print("print"), stderr: print("error") }));
  say("status", { text: "Loading packages" });
  await again(async () => {
    const names = ["pydantic", "micropip", "anyio", "tzdata"];
    await py.loadPackage(names, { messageCallback() {}, errorCallback() {} });
    if (!names.every((name) => name in py.loadedPackages)) throw new Error("a package is missing");
  });
  py.unpackArchive(zip, "zip", { extractDir: py.runPython("import site; site.getsitepackages()[0]") });
  py.registerJsModule("_studio", {
    send: (text) => postMessage(text),
    ask: (name, args) =>
      new Promise((resolve) => {
        asked.set(++last, resolve);
        say("ask", { id: last, name, args: JSON.parse(args) });
      }),
  });
  py.FS.writeFile(py.runPython("site.getsitepackages()[0]") + "/pywui_studio.py", source);
  kernel = py.pyimport("pywui_studio");
  if (kept) kernel.restore(py.toPy(kept));
  const toPy = (value) => py.toPy(value);
  return {
    start: (m) => kernel.start(toPy(m.files), m.system),
    stop: () => kernel.stop(),
    swap: async (m) => {
      await kernel.stop();
      kernel.swap(toPy(m.kept ?? {}));
    },
    prompt: async (m) => {
      const result = await kernel.prompt(m.source);
      say("prompted", { id: m.id, ...result.toJs({ dict_converter: Object.fromEntries }) });
      result.destroy();
    },
    complete: (m) => {
      const found = kernel.complete(m.text);
      say("completed", { id: m.id, found: found.toJs() });
      found.destroy();
    },
    invoke: (m) => kernel.invoke(m.id, m.command, py.runPython("lambda b: b.to_bytes()")(m.body ?? new TextEncoder().encode("{}")), toPy(m.headers)),
    describe: (m) => say("described", { id: m.id, json: kernel.describe() }),
    emit: (m) => kernel.page_event(m.event, m.payload),
    device: (m) => kernel.phone_event(m.id, m.event),
  };
}

let ready;
onmessage = ({ data }) => {
  if (data.t === "boot") {
    ready = boot(data);
    ready.then(() => say("booted"), (e) => say("broken", { text: String(e.message ?? e) }));
    return;
  }
  if (data.t === "answer") {
    asked.get(data.id)?.(data.json);
    asked.delete(data.id);
    return;
  }
  const act = async () => {
    try {
      await (await ready)[data.t](data);
    } catch (e) {
      if (data.t === "describe") return say("described", { id: data.id, error: String(e.message ?? e) });
      say("log", { level: "error", text: `${e.message ?? e}\n` });
    }
  };
  // starting and stopping wait for each other; calls don't wait
  if (data.t === "start" || data.t === "stop" || data.t === "swap") queue = queue.then(act);
  else if (data.t === "invoke" || data.t === "prompt" || data.t === "describe") queue.then(act); // the page may be there first
  else act();
};
