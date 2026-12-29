import "./studio.css"
import { zipSync, strToU8 } from "fflate"
import { answer, download, native, senses, stopStreams, stream, unstream, type App, type Stage } from "./device"
import { builder } from "./build"
import { editor } from "./editor"
import { onPhone } from "./go"
import { tree } from "./tree"
import { edge, h, icon, menu, sure, tool } from "./ui"

export type Systems = "macos" | "windows" | "linux" | "android" | "ios"
type File = string | { b64: string }
type Files = Record<string, File>

const PROJECTS = [
  { value: "react", title: "React", note: "A new app, in TypeScript", group: "New app" },
  { value: "preact", title: "Preact", note: "The same, lighter", group: "New app" },
  { value: "vanilla", title: "No framework", note: "TypeScript and the page", group: "New app" },
  { value: "coins", title: "Coins", note: "What you spend. The tutorial's app", group: "Examples" },
  { value: "showcase", title: "Showcase", note: "Notes, with SQLite", group: "Examples" },
  { value: "phone", title: "Phone", note: "Sensors, camera, notifications", group: "Examples" },
]
const SYSTEMS: [Systems, string, string][] = [["macos", "macOS", "macOS"], ["windows", "Windows", "Windows"], ["linux", "Linux", "Linux"], ["android", "Android", "Android"], ["ios", "iPhone", "iPhone"]]
const FILES_KEY = (id: string) => `studio.files.${id}`
const DATA_KEY = (id: string) => `studio.data.${id}`
const read = (store: Storage, key: string) => { try { return JSON.parse(store.getItem(key) ?? "null") } catch { return null } }
const write = (store: Storage, key: string, value: unknown) => { try { store.setItem(key, JSON.stringify(value)); return true } catch { return false } }

export function studio(root: HTMLElement) {
  // ── What is known ─────────────────────────────────────────────────────────────────────────
  const asked = new URLSearchParams(location.search).get("project")
  const known = (id: unknown) => PROJECTS.some((p) => p.value === id)
  let id: string = known(asked) ? asked! : known(read(localStorage, "studio.project")) ? read(localStorage, "studio.project") : "react"
  let system: Systems = SYSTEMS.some(([s]) => s === read(localStorage, "studio.system")) ? read(localStorage, "studio.system") : "macos"
  let original: Files = {}
  let files: Files = {}
  let folders: string[] = [] // those without a file
  let file = ""
  let app: App = { name: "", version: "", identifier: "", plugins: [] }
  let booted = false, alive = true, running = false, pageThere = false
  const abort = new AbortController()

  // ── What is seen ──────────────────────────────────────────────────────────────────────────
  const status = h("span", { class: "state", role: "status" }, "Loading Python")
  const projects = menu("Project", PROJECTS, (next) => open(next))
  const systems = h("div", { class: "seg", role: "group", "aria-label": "System" }, ...SYSTEMS.map(([s, title, mark]) =>
    h("button", { type: "button", "aria-pressed": s === system, title, "aria-label": title, "data-system": s, onclick: () => choose(s) }, h("i", { class: `device ${mark}`, "aria-hidden": "true" }))))
  const run = h("button", { type: "button", class: "go", onclick: () => (booted ? start(true, true) : revive()) }, "Run")
  const stop = h("button", { type: "button", class: "plain", onclick: () => kill() }, "Stop")
  const save = h("button", { type: "button", class: "plain", title: "The project, to go on with on your computer", onclick: () => zip() }, "Download")
  const phoneButton = h("button", { type: "button", class: "plain phone", title: "Open the app on your Android phone", onclick: () => go.open() }, icon("send"), "Phone")
  const buildButton = h("button", { type: "button", class: "plain phone", title: "Installers for computers and Android, made by GitHub", hidden: true, onclick: () => build.open() }, icon("box"), "Build")
  const reset = h("button", { type: "button", class: "plain", onclick: () => again() }, "Start over")
  const VIEWS = [["files", "Files", "files"], ["code", "Code", "code"], ["app", "App", "phone"], ["console", "Console", "console"]] as const
  const views = h("div", { class: "views", role: "group", "aria-label": "View" }, ...VIEWS.map(([v, name, mark]) =>
    h("button", { type: "button", "aria-pressed": v === "code", "data-to": v, onclick: () => view(v) }, icon(mark), name)))

  const code = h("div", { class: "code" })
  const fileName = h("span", { class: "open-file" })
  const picture = h("div", { class: "picture", hidden: true })

  const frame = h("iframe", { title: "The app you write", src: "/studio/run.html", sandbox: "allow-scripts allow-forms allow-modals", allow: "autoplay; clipboard-write" })
  const title = h("span", { class: "title" })
  const cover = h("div", { class: "cover" }, h("span", { class: "spinner", "aria-hidden": "true" }), h("p", null, "Loading Python"))
  const boxes = h("div", { class: "boxes" })
  const toasts = h("div", { class: "toasts" })
  const light = h("i", { class: "torch", hidden: true, title: "Flashlight" })
  const screen = h("div", { class: "screen" }, frame, cover, boxes, toasts)
  const clock = h("span", { class: "clock" })
  const charge = h("i", { class: "charge" })
  const signal = h("i", { class: "signal" })
  const marks = h("span", { class: "marks", "aria-hidden": "true" }, h("i", { class: "cell" }, h("b"), h("b"), h("b"), h("b")), signal, charge)
  const bar = h("div", { class: "bar" }, h("span", { class: "dots", "aria-hidden": "true" }, h("i"), h("i"), h("i")), title, clock, marks)
  const glass = h("div", { class: "glass" }, bar, screen, h("div", { class: "home", "aria-hidden": "true" }))
  const drawn = h("div", { class: "drawn" }, h("i", { class: "key a" }), h("i", { class: "key b" }), h("i", { class: "key c" }), h("i", { class: "key d" }), glass, h("i", { class: "eye", "aria-hidden": "true" }), light)
  const scaleText = h("button", { type: "button", class: "scale", title: "Fit the device in its pane", onclick: () => { zoom = 0; fit() } })
  const turn = tool("rotate", "Turn the phone", () => { lying = !lying; fit() })
  const handles = h("div", { class: "handles", role: "group", "aria-label": "Device" },
    turn, tool("reload", "Load the page again", () => { if (alive) start(false, true) }), h("span", { class: "sep" }),
    tool("minus", "Smaller", () => magnify(-0.1)), scaleText, tool("plus", "Larger", () => magnify(0.1)))
  const stand = h("div", { class: "stand" }, drawn)
  const place = h("div", { class: "place" }, stand, handles)

  const log = h("div", { class: "log", role: "log", "aria-label": "What the app says", tabindex: "0" })
  const calls = h("div", { class: "log calls", tabindex: "0", hidden: true })
  const shell = h("div", { class: "log shell", hidden: true })
  const senseBox = h("div", { class: "log senses", hidden: true })
  const tabs = h("div", { class: "tabs", role: "tablist" })
  const panels: [string, string, HTMLElement][] = [["log", "Console", log], ["shell", "Python", shell], ["calls", "Calls", calls], ["senses", "Device", senseBox]]
  for (const [key, name, panel] of panels) {
    panel.id = `studio-${key}`
    tabs.append(h("button", { type: "button", role: "tab", "aria-controls": panel.id, "aria-selected": key === "log", "data-tab": key, onclick: () => { tab(key); openPanel(true) } }, name))
  }
  tabs.append(h("button", { type: "button", class: "clear", onclick: () => { log.replaceChildren(); calls.replaceChildren() } }, "Clear"))
  const fold = tool("down", "Close the panel", () => openPanel(below.hasAttribute("data-closed")), { class: "tool fold" })
  tabs.append(fold)
  const below = h("div", { class: "below" }, tabs, log, shell, calls, senseBox)

  root.className = "studio"
  root.dataset.view = "code"
  const explorer = tree({
    names: () => Object.keys(files),
    folders: () => folders,
    current: () => file,
    open: (name) => { show(name); view("code") },
    create: (name, folder) => {
      if (folder) { folders.push(name); return keep() }
      files[name] = ""
      changedNames([name])
      show(name)
      view("code")
    },
    move: (from, to, folder) => {
      const renamed = (n: string) => (folder && n.startsWith(`${from}/`) ? to + n.slice(from.length) : n === from ? to : n)
      const moved = Object.keys(files).filter((n) => renamed(n) !== n)
      const open = renamed(file)
      files = Object.fromEntries(Object.entries(files).map(([n, f]) => [renamed(n), f]))
      folders = folders.map(renamed)
      changedNames([...moved, ...moved.map(renamed)])
      if (folder) { folders = folders.filter((f) => f !== from && !f.startsWith(`${from}/`)); keep() }
      if (open !== file) show(open)
    },
    remove: async (name, folder) => {
      const gone = Object.keys(files).filter((n) => n === name || (folder && n.startsWith(`${name}/`)))
      if (!(await sure(`Delete ${name.split("/").pop()}?`, gone.length > 1 ? `The folder has ${gone.length} files. “Start over” brings back those of the project.` : "“Start over” brings back the files of the project.", "Delete"))) return
      for (const n of gone) delete files[n]
      folders = folders.filter((f) => f !== name && !f.startsWith(`${name}/`))
      changedNames(gone)
      if (gone.includes(file)) show(main())
      else explorer.draw()
    },
  })
  // ── Panes, in the sizes someone gave them ─────────────────────────────────────────────────
  const sizes: { side?: number; device?: number; below?: number; closed?: boolean } = read(localStorage, "studio.sizes") ?? {}
  const work = h("div", { class: "work" })
  const between = (v: number, low: number, high: number) => Math.round(Math.max(low, Math.min(high, v)))
  function lay() {
    for (const key of ["side", "device", "below"] as const) sizes[key] === undefined ? root.style.removeProperty(`--${key}`) : root.style.setProperty(`--${key}`, key === "device" ? `min(${sizes.device}px, 100% - min(var(--side, 210px), 40vw) - 250px)` : `${sizes[key]}px`)
    below.toggleAttribute("data-closed", !!sizes.closed)
    fold.replaceChildren(icon(sizes.closed ? "up" : "down"))
    fold.title = sizes.closed ? "Open the panel (Ctrl+J)" : "Close the panel (Ctrl+J)"
    fold.setAttribute("aria-label", sizes.closed ? "Open the panel" : "Close the panel")
    fold.setAttribute("aria-expanded", String(!sizes.closed))
    write(localStorage, "studio.sizes", sizes)
  }
  function openPanel(on: boolean) { sizes.closed = !on; lay() }
  const sideEdge = edge("Files", true, (e) => e.clientX - work.getBoundingClientRect().left, () => explorer.root.offsetWidth, (v) => {
    sizes.side = v === null ? undefined : between(v, 130, work.clientWidth - place.offsetWidth - 240)
    lay()
  })
  const deviceEdge = edge("App", true, (e) => work.getBoundingClientRect().right - e.clientX, () => place.offsetWidth, (v) => {
    sizes.device = v === null ? undefined : between(v, 240, work.clientWidth - explorer.root.offsetWidth - 240)
    lay()
  })
  const belowEdge = edge("Panel", false, (e) => root.getBoundingClientRect().bottom - e.clientY, () => below.offsetHeight, (v) => {
    // pushed to the bottom, it closes
    if (v !== null && v < 70) sizes.closed = true
    else { sizes.closed = false; sizes.below = v === null ? undefined : between(v, 100, root.clientHeight - 200) }
    lay()
  })
  // for a small screen, which has no room for them at the top
  explorer.root.append(h("div", { class: "side-foot" }, h("button", { type: "button", onclick: () => go.open() }, "Phone"), h("button", { type: "button", class: "builds", onclick: () => build.open() }, "Build"), h("button", { type: "button", onclick: () => zip() }, "Download"), h("button", { type: "button", onclick: () => again() }, "Start over")))
  work.append(explorer.root, sideEdge, h("div", { class: "write" }, h("div", { class: "head" }, fileName), code, picture), deviceEdge, place)
  root.append(h("div", { class: "tools" }, projects.root, run, stop, status, systems, phoneButton, buildButton, reset, save), work, belowEdge, below, views)
  addEventListener("keydown", (e) => {
    if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && (e.key === "j" || e.key === "`")) { e.preventDefault(); openPanel(!!sizes.closed) }
  }, { signal: abort.signal })
  lay()

  const edit = editor(code, (text) => changed(file, text))

  function view(v: string) {
    root.dataset.view = v
    views.querySelectorAll("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.to === v)))
    fit()
  }
  function tab(key: string) {
    for (const [k, , panel] of panels) panel.hidden = k !== key
    tabs.querySelectorAll<HTMLElement>("[data-tab]").forEach((b) => b.setAttribute("aria-selected", String(b.dataset.tab === key)))
    tabs.querySelector<HTMLElement>(`[data-tab=${key}]`)!.classList.remove("news")
    if (key === "shell") prompt.focus()
  }
  function say(text: string, kind = "") {
    status.textContent = text
    status.dataset.kind = kind
    // what runs here goes to the phone too
    if (text === "Running") go.changed()
  }

  // ── The console ───────────────────────────────────────────────────────────────────────────
  const PLACE = /((?:src|src-python|public|tests)\/[\w./-]+|index\.html|package\.json|pyproject\.toml)(?::(\d+)(?::(\d+))?|", line (\d+))?/g
  function append(panel: HTMLElement, level: string, text: string) {
    const down = panel.scrollHeight - panel.scrollTop - panel.clientHeight < 40
    const line = h("div", { class: level })
    let from = 0
    for (const m of text.matchAll(PLACE)) {
      if (!(m[1] in files)) continue
      line.append(text.slice(from, m.index), h("button", { type: "button", class: "where", onclick: () => show(m[1], Number(m[2] ?? m[4]) || undefined, Number(m[3]) || 1) }, m[0]))
      from = m.index + m[0].length
    }
    line.append(text.slice(from).replace(/\n$/, ""))
    panel.append(line)
    while (panel.childElementCount > 500) panel.firstElementChild!.remove()
    if (down) panel.scrollTop = panel.scrollHeight
    if (level === "error" && panel === log && (log.hidden || sizes.closed)) tabs.querySelector("[data-tab=log]")!.classList.add("news")
  }

  // ── The calls of the page to Python ───────────────────────────────────────────────────────
  const open_calls = new Map<number, { at: number; row: HTMLElement }>()
  const short = (text = "") => (text.length > 300 ? `${text.slice(0, 300)}…` : text)
  function called({ id, command, body }: { id: number; command: string; body: string }) {
    if (["screen:set_bars"].includes(command)) return
    const row = h("div", null, h("b", null, command), " ", h("span", null, short(body)))
    append(calls, "", "")
    calls.lastElementChild!.replaceChildren(row)
    open_calls.set(id, { at: performance.now(), row })
  }
  function answered({ id, reply, error }: { id: number; reply?: string; error?: string }) {
    const c = open_calls.get(id)
    if (!c) return
    open_calls.delete(id)
    c.row.append(h("span", { class: error === undefined ? "reply" : "error" }, ` → ${short(error ?? reply)}`), h("i", null, ` ${Math.round(performance.now() - c.at)} ms`))
  }

  // ── The prompt of Python ──────────────────────────────────────────────────────────────────
  const past: string[] = []
  let at = 0, asking = 0
  const said = h("div", { class: "said" }, h("div", { class: "info" }, "The names of your app are here. Try the name of a command, or `await month()`."))
  const prompt = h("textarea", { rows: "1", "aria-label": "Python prompt", spellcheck: "false", autocapitalize: "off", autocomplete: "off" })
  shell.append(said, h("label", { class: "prompt" }, h("span", { "aria-hidden": "true" }, ">>>"), prompt))
  const grow = () => { prompt.rows = Math.min(8, prompt.value.split("\n").length) }
  prompt.oninput = grow
  prompt.onkeydown = (e) => {
    const block = /:\s*$/.test(prompt.value) || prompt.value.includes("\n")
    if (e.key === "Enter" && !e.shiftKey && (!block || /\n\s*$/.test(prompt.value))) {
      e.preventDefault()
      const source = prompt.value.trimEnd()
      if (!source) return
      past.push(source)
      at = past.length
      append(said, "asked", source)
      prompt.value = ""
      grow()
      if (!booted) return append(said, "error", "Python isn't running: press Run.")
      send({ t: "python", m: { t: "prompt", id: ++asking, source } })
    } else if (e.key === "Tab" && !e.shiftKey && /[\w.]$/.test(prompt.value)) {
      e.preventDefault()
      send({ t: "python", m: { t: "complete", id: ++asking, text: prompt.value } })
    } else if ((e.key === "ArrowUp" || e.key === "ArrowDown") && !prompt.value.includes("\n")) {
      const next = at + (e.key === "ArrowUp" ? -1 : 1)
      if (next < 0 || next > past.length) return
      e.preventDefault()
      at = next
      prompt.value = past[at] ?? ""
      grow()
    }
  }
  function completed(found: string[]) {
    if (!found.length) return
    const word = prompt.value.match(/[\w.]*$/)![0]
    let common = found[0]
    for (const f of found) while (!f.startsWith(common)) common = common.slice(0, -1)
    if (common.length > word.length) prompt.value = prompt.value.slice(0, prompt.value.length - word.length) + common
    else append(said, "info", found.join("  "))
  }

  // ── The device ────────────────────────────────────────────────────────────────────────────
  const slider = (label: string, key: "level" | "x" | "y" | "z", min: number, max: number, back = false) => {
    const input = h("input", { type: "range", min, max, step: "0.01", value: senses[key] })
    input.oninput = () => { senses[key] = Number(input.value); if (key === "level") power() }
    if (back) input.onchange = () => { input.value = "0"; senses[key] = 0 }
    return h("label", null, label, input)
  }
  const field = (label: string, key: "latitude" | "longitude" | "code") => {
    const input = h("input", { value: senses[key], type: key === "code" ? "text" : "number", step: "any" })
    input.oninput = () => { (senses as any)[key] = key === "code" ? input.value : Number(input.value) }
    return h("label", null, label, input)
  }
  const charging = h("input", { type: "checkbox" })
  charging.onchange = () => { senses.charging = charging.checked; power() }
  const network = h("div", { class: "seg", role: "group", "aria-label": "Network" }, ...([["wifi", "Wi-Fi"], ["cellular", "Mobile"], ["none", "None"]] as const).map(([n, name]) =>
    h("button", { type: "button", "aria-pressed": n === senses.network, "data-net": n, onclick: () => { senses.network = n; power() } }, name)))
  /** The marks of the phone's bar. */
  function power() {
    charge.style.setProperty("--level", String(senses.level))
    charge.dataset.state = senses.charging ? "charging" : senses.level <= 0.2 ? "low" : ""
    signal.dataset.net = senses.network
    network.querySelectorAll<HTMLElement>("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.net === senses.network)))
  }
  power()
  senseBox.append(
    h("p", { class: "info" }, "What the phone answers when Python asks. A computer has no battery, sensors or location for pywui."),
    h("div", { class: "grid" }, slider("Battery", "level", 0, 1), h("label", null, "Charging", charging), h("div", { class: "of" }, "Network", network),
      field("Latitude", "latitude"), field("Longitude", "longitude"), field("Next code to scan", "code"),
      slider("Turn around x", "x", -4, 4, true), slider("Turn around y", "y", -4, 4, true), slider("Turn around z", "z", -4, 4, true)))

  let size = { width: 800, height: 600 }
  const phone = () => system === "android" || system === "ios"
  let zoom = 0 // 0: as large as the pane allows
  let lying = false
  let shown = 1
  function magnify(by: number) { zoom = Math.max(0.3, Math.min(2, Math.round((shown + by) * 10) / 10)); fit() }
  /** The window at its real size, made smaller when there is no room. */
  function fit() {
    let [w, height] = phone() ? (system === "ios" ? [393, 852] : [412, 892]) : [size.width, size.height + 32]
    drawn.toggleAttribute("data-lying", phone() && lying)
    if (phone() && lying) [w, height] = [height, w]
    const frame = phone() ? 24 : 0
    const scale = zoom || Math.min(1, (place.clientWidth - 32 - frame) / w, (place.clientHeight - 76 - frame) / height)
    if (!(scale > 0)) return
    shown = scale
    drawn.style.width = `${w}px`
    drawn.style.height = `${height}px`
    drawn.style.transform = `scale(${scale})`
    // the room it takes once scaled, so that the pane can scroll when it is larger
    stand.style.width = `${(w + frame) * scale}px`
    stand.style.height = `${(height + frame) * scale}px`
    stand.style.setProperty("--frame", `${(frame / 2) * scale}px`)
    scaleText.textContent = `${Math.round(scale * 100)}%`
  }
  /** The bars of a phone take the colour of the page, and its text the one that can be read. */
  function paint(color: string) {
    const [r, g, b] = (color.match(/[\d.]+/g) ?? []).map(Number)
    if (![r, g, b].every((n) => n >= 0 && n <= 255)) return
    glass.style.setProperty("--skin", `rgb(${r}, ${g}, ${b})`)
    glass.style.setProperty("--on-skin", (r * 299 + g * 587 + b * 114) / 1000 > 140 ? "#111" : "#fff")
  }
  function dress() {
    drawn.dataset.system = system
    systems.querySelectorAll<HTMLElement>("button").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.system === system)))
    paint("rgb(255, 255, 255)")
    turn.hidden = !phone()
    bar.hidden = false
    zoom = 0
    fit()
  }
  const tick = () => { clock.textContent = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }) }
  tick()
  const minutes = setInterval(tick, 10_000)

  const stage: Stage = {
    system: () => system,
    app: () => app,
    toPython: (m) => send({ t: "python", m }),
    log: (level, text) => append(log, level, text),
    title: (text) => { title.textContent = text },
    bars: (color) => { if (phone() && /^#[0-9a-f]{6}$/i.test(color ?? "")) paint([1, 3, 5].map((i) => parseInt(color!.slice(i, i + 2), 16)).join(",")) },
    shake: () => { drawn.animate([{ marginLeft: "0" }, { marginLeft: "3px" }, { marginLeft: "-3px" }, { marginLeft: "0" }], { duration: 60, iterations: 4 }) },
    light: (on) => { light.hidden = !on },
    fullscreen: (on) => { bar.hidden = on },
    exit: () => { cover_("The app has ended.", false); send({ t: "close" }); send({ t: "python", m: { t: "stop" } }); running = pageThere = false; say("Ended") },
    restart: () => start(true, true),
    screen: () => screen,
    box: (head, text, buttons, input) => new Promise((resolve) => {
      const typed = input === undefined ? null : h("input", { value: input, "aria-label": head })
      const done = (button: string) => { box.remove(); resolve({ button, text: typed?.value ?? "" }) }
      const box = h("form", { class: "box", role: "dialog", "aria-label": head, onsubmit: (e: Event) => { e.preventDefault(); done(buttons.at(-1)![0]) } },
        h("strong", null, head), h("p", null, text), ...(typed ? [typed] : []),
        h("div", null, ...buttons.map(([key, label], i) => h("button", i === buttons.length - 1 ? { type: "submit", class: "first" } : { type: "button", onclick: () => done(key) }, label))))
      boxes.append(box)
      ;(typed ?? box.querySelector<HTMLElement>(".first"))!.focus({ preventScroll: true })
    }),
    toast: (head, text, actions, tap) => {
      const gone = () => toast.remove()
      const toast = h("div", { class: "toast", role: "status" },
        h("button", { type: "button", class: "tap", onclick: () => { gone(); tap(null) } }, h("small", null, app.name), h("strong", null, head), text),
        ...actions.map(([key, label]) => h("button", { type: "button", onclick: () => { gone(); tap(key) } }, label)))
      toasts.append(toast)
      setTimeout(gone, 8000)
    },
  }
  function cover_(text: string | null, busy = true) {
    cover.hidden = text === null
    cover.classList.toggle("busy", busy)
    cover.lastElementChild!.textContent = text ?? ""
  }

  // ── The files ─────────────────────────────────────────────────────────────────────────────
  function show(name: string, line?: number, column?: number) {
    const kept = files[name]
    if (kept === undefined) return
    file = name
    fileName.textContent = name
    const text = typeof kept === "string"
    code.hidden = !text
    picture.hidden = text
    if (text) edit.open(name, kept, line, column)
    else {
      const kind = { png: "image/png", ico: "image/x-icon", jpg: "image/jpeg", webp: "image/webp", gif: "image/gif" }[name.split(".").pop()!]
      picture.replaceChildren(kind ? h("img", { src: `data:${kind};base64,${kept.b64}`, alt: name }) : "This file isn't text.")
    }
    if (line) view("code")
    explorer.choose(name)
  }
  function changedNames(names: string[]) {
    // a folder that has a file is no longer empty, and one that lost its last stays
    folders = [...new Set([...folders, ...names.map((n) => n.split("/").slice(0, -1).join("/"))])].filter((f) => f && !Object.keys(files).some((n) => n.startsWith(`${f}/`)))
    keep()
    names.forEach(later)
  }
  const main = () => Object.keys(files).find((n) => /^src-python\/[^/]+\/__init__\.py$/.test(n)) ?? "index.html"
  let full = false
  function keep() {
    const mine: Files = {}
    for (const [n, f] of Object.entries(files)) if (f !== original[n]) mine[n] = f
    const gone = Object.keys(original).filter((n) => !(n in files))
    if (!write(localStorage, FILES_KEY(id), { mine, gone, folders }) && !full) {
      full = true
      append(log, "warn", "This browser has no more room for your changes: download the project to keep them.\n")
    }
  }

  // ── What changed starts again, like `pywui dev` ───────────────────────────────────────────
  let slow = 0
  let soon = 0, python = false, page = false
  const isPython = (n: string) => n.startsWith("src-python/") || n === "pyproject.toml"
  function changed(name: string, text: string) {
    if (files[name] === text) return
    files[name] = text
    keep()
    later(name)
  }
  function later(name: string) {
    if (isPython(name)) python = true
    else if (!/^(tests\/|\.|.*\.md$)/.test(name)) page = true
    clearTimeout(soon)
    if (alive) soon = window.setTimeout(() => (python || page) && start(python, page), 600)
  }
  const send = (m: object) => frame.contentWindow?.postMessage(m, "*")
  const project = () => ({ files, system, store: read(sessionStorage, `studio.store.${id}`) ?? {} })
  function start(py: boolean, pg: boolean, more = {}) {
    clearTimeout(soon)
    python = page = false
    if (!booted && !alive) return
    if (py) {
      stopStreams()
      running = false
      say("Starting")
      // the page stays while the new code starts, but for one that takes long
      clearTimeout(slow)
      slow = window.setTimeout(() => { if (!running && alive && status.dataset.kind !== "bad") cover_("Starting") }, 700)
    }
    alive = true
    send({ t: "update", project: project(), python: py, page: pg || !pageThere, ...more })
  }
  function kill() {
    alive = ready = booted = running = pageThere = false
    clearTimeout(soon)
    stopStreams()
    boxes.replaceChildren()
    send({ t: "close" })
    send({ t: "python", m: { t: "stop" } })
    // a loop that never waits can only be stopped with its thread
    send({ t: "kill", kept: read(sessionStorage, DATA_KEY(id)) })
    cover_("Stopped", false)
    say("Stopped")
  }
  function revive() {
    alive = true
    send({ t: "update", project: project(), python: true, page: true })
    say(ready ? "Starting" : "Loading Python")
    cover_(ready ? "Starting" : "Loading Python")
    booted = ready
  }
  let ready = false // the thread of Python has loaded
  async function open(next: string, first = false) {
    const answer = await fetch(`/studio/projects/${next}.json`, { signal: abort.signal }).catch(() => null)
    if (!answer?.ok) return append(log, "error", "The project could not be loaded. Try again.\n")
    id = next
    projects.set(id)
    build.swapped()
    original = await answer.json()
    files = { ...original }
    folders = []
    const kept = read(localStorage, FILES_KEY(id))
    if (kept) { Object.assign(files, kept.mine); for (const n of kept.gone ?? []) delete files[n]; folders = kept.folders ?? [] }
    write(localStorage, "studio.project", id)
    edit.forget()
    boxes.replaceChildren()
    toasts.replaceChildren()
    log.replaceChildren()
    calls.replaceChildren()
    const code = main().split("/").slice(0, -1)
    explorer.load(read(localStorage, `studio.open.${id}`) ?? ["src", ...code.map((_, i) => code.slice(0, i + 1).join("/"))], (open) => write(localStorage, `studio.open.${id}`, open))
    show(main())
    pageThere = false
    if (!first) { cover_("Starting"); start(true, true, { swap: true, kept: read(sessionStorage, DATA_KEY(id)) }) }
  }
  function choose(s: Systems) {
    if (s === system) return
    system = s
    write(localStorage, "studio.system", s)
    dress()
    boxes.replaceChildren()
    toasts.replaceChildren()
    if (alive) { cover_("Starting"); pageThere = false; start(true, true) }
  }
  async function again() {
    if (!(await sure("Start over?", "The project goes back to what it was. Your changes, and what the app saved, are lost.", "Start over"))) return
    localStorage.removeItem(FILES_KEY(id))
    sessionStorage.removeItem(DATA_KEY(id))
    sessionStorage.removeItem(`studio.store.${id}`)
    alive = true
    open(id)
  }
  const nameOf = () => (typeof files["pyproject.toml"] === "string" && files["pyproject.toml"].match(/^name = "([\w.-]+)"/m)?.[1]) || "my-app"
  const readmeOf = (name: string) => `# ${name}\n\nMade in Pywui Studio. You need [uv](https://docs.astral.sh/uv/) and [Node.js](https://nodejs.org/).\n\n\`\`\`sh\nnpm install\nuv sync\nuv run pywui dev      # the app, that changes when you save\nuv run pywui build    # an installer for your system\n\`\`\`\n\nhttps://pywui.vercel.app\n`
  function zip() {
    const name = nameOf(), readme = readmeOf(name)
    const all: Record<string, Uint8Array> = {}
    for (const f of folders) all[`${name}/${f}/`] = new Uint8Array()
    for (const [n, f] of Object.entries({ "README.md": readme, ...files } as Files)) all[`${name}/${n}`] = typeof f === "string" ? strToU8(f) : Uint8Array.from(atob(f.b64), (c) => c.charCodeAt(0))
    download(`${name}.zip`, zipSync(all))
  }

  // ── What comes back ───────────────────────────────────────────────────────────────────────
  const asked_ = new Map<number, (m: any) => void>()
  let question = 0
  /** Asks the frame, or Python in it, for one answer. */
  const ask = (m: object, python = false) => new Promise<any>((resolve, reject) => {
    const id = ++question
    const late = setTimeout(() => { asked_.delete(id); reject(new Error("Python is busy: stop the app and run it again.")) }, 60_000)
    asked_.set(id, (a) => { clearTimeout(late); asked_.delete(id); a.error === undefined ? resolve(a) : reject(new Error(a.error)) })
    send(python ? { t: "python", m: { ...m, id } } : { ...m, id })
  })
  const go = onPhone({
    button: phoneButton,
    ready: () => running && pageThere,
    files: () => files,
    describe: async () => JSON.parse((await ask({ t: "describe" }, true)).json),
    page: async () => (await ask({ t: "pack" })).files,
    log: (level, text) => append(log, level, text),
  })

  const build = builder({
    button: buildButton,
    id: () => id,
    files: () => files,
    readme: () => readmeOf(nameOf()),
    write: (name, text) => { files[name] = text; keep(); if (file === name) show(name); later(name) },
    log: (level, text) => append(log, level, text),
  })

  function fromPython(m: any) {
    switch (m.t) {
      case "described": return asked_.get(m.id)?.(m)
      case "status": if (alive) { say(m.text); if (!running) cover_(m.text) } return
      case "booted": ready = true; if (alive) booted = true; return
      case "broken": ready = booted = false; say("Python stopped", "bad"); cover_(m.text, false); return append(log, "error", m.text)
      case "ready":
        if (!alive) return
        booted = running = true
        app = { name: m.name, version: m.version, identifier: m.identifier, plugins: m.plugins }
        title.textContent = m.window.title ?? m.name
        size = { width: Math.min(m.window.width ?? 800, 1600), height: Math.min(m.window.height ?? 600, 1200) }
        fit()
        if (pageThere) { say("Running", "good"); cover_(null) } else { say("Building the page"); cover_("Building the page") }
        return
      case "failed":
        if (!alive) return
        booted = true
        say("Error in Python", "bad")
        cover_("Python has an error: see the console.", false)
        tab("log")
        return append(log, "error", m.text)
      case "client": {
        // `pywui dev` writes these files each time the commands change
        const bare = (f?: File) => (typeof f === "string" ? f.replace(/\s+/g, "") : "")
        const news = Object.entries(m.files as Record<string, string>).filter(([n, text]) => bare(files[n]) !== bare(text))
        for (const [n, text] of news) files[n] = text
        if (!news.length) return
        keep()
        if (news.some(([n]) => n === file)) show(file)
        else explorer.draw()
        return start(false, true)
      }
      case "log": return append(log, m.level, m.text)
      case "kept": return void write(sessionStorage, DATA_KEY(id), m.files)
      case "download": return download(m.name, m.b64)
      case "ask": {
        const back = (json: object) => send({ t: "python", m: { t: "answer", id: m.id, json: JSON.stringify(json) } })
        return void answer(stage, m.name, m.args).then((ok) => back({ ok: ok ?? null }), (e) => back({ error: String(e.message ?? e) }))
      }
      case "stream": return stream(stage, m.id, m.name, m.args)
      case "unstream": return unstream(m.id)
      case "notify": return stage.toast(m.title, m.body, [], () => {})
      case "window":
        if (m.action === "set_title") stage.title(String(m.value))
        else if (m.action === "set_fullscreen") stage.fullscreen(!!m.value)
        else if (m.action === "close" || m.action === "destroy") stage.exit()
        return
      case "exit": return stage.exit()
      case "restart": return stage.restart()
      case "prompted": return append(said, m.ok ? "" : "error", m.text || (m.ok ? "" : "error"))
      case "completed": return completed(m.found)
    }
  }
  async function here() {
    const get = async (name: string) => { const r = await fetch(`/studio/${name}`, { signal: abort.signal }); if (!r.ok) throw new Error(`${name}: ${r.status}`); return r }
    try {
      const [zip, kernel, worker] = await Promise.all([get("pywui.zip").then((r) => r.arrayBuffer()), get("kernel.py").then((r) => r.text()), get("worker.js").then((r) => r.text()), open(id, true)])
      send({ t: "setup", site: location.origin, zip, kernel, worker, kept: read(sessionStorage, DATA_KEY(id)), project: project() })
    } catch (e) {
      if (abort.signal.aborted) return
      say("Not loaded", "bad")
      cover_(`The studio could not be loaded (${(e as Error).message}). Reload the page.`, false)
    }
  }
  addEventListener("message", ({ data: m, source }) => {
    if (source !== frame.contentWindow || typeof m?.t !== "string") return
    switch (m.t) {
      case "here": return void here()
      case "python": return fromPython(m.m)
      case "packed": return asked_.get(m.id)?.(m)
      case "built": pageThere = true; if (running) { say("Running", "good"); cover_(null) } return
      case "unbuilt":
        say("Error in the page", "bad")
        if (!pageThere) cover_("The page has an error: see the console.", false)
        tab("log")
        return append(log, "error", `${m.text}\n`)
      case "log": return append(log, m.level, m.text)
      case "paint": if (phone()) paint(String(m.color)); return
      case "called": return called(m)
      case "answered": return answered(m)
      case "store": return void write(sessionStorage, `studio.store.${id}`, m.store)
      case "native": {
        const back = (more: object) => m.id && send({ t: "toPage", m: { t: "answer", id: m.id, ...more } })
        return void native(stage, m.command, m.args).then((v) => back({ json: JSON.stringify(v ?? null) }), (e) => { append(log, "error", `${e.message ?? e}\n`); back({ error: String(e.message ?? e) }) })
      }
    }
  }, { signal: abort.signal })

  const watch = new ResizeObserver(fit)
  watch.observe(place)
  dress()
  cover_("Loading Python")
  return {
    unmount() { abort.abort(); go.stop(); build.stop(); stopStreams(); clearInterval(minutes); clearTimeout(soon); clearTimeout(slow); watch.disconnect(); edit.destroy(); root.replaceChildren() },
  }
}
