// The device that is drawn: what it answers when Python or the page of the app asks for something
// that a browser tab doesn't have.
import type { Systems } from "./studio"

export interface Senses {
  level: number; charging: boolean; network: "wifi" | "cellular" | "none"
  latitude: number; longitude: number
  x: number; y: number; z: number
  code: string
}
export const senses: Senses = { level: 0.8, charging: false, network: "wifi", latitude: 48.8584, longitude: 2.2945, x: 0, y: 0, z: 0, code: "https://pywui.vercel.app" }

export interface App { name: string; version: string; identifier: string; plugins: string[] }

/** What the drawing lets this file do. */
export interface Stage {
  system(): Systems
  app(): App
  toPython(message: object): void
  log(level: string, text: string): void
  title(text: string): void
  bars(color: string | null): void
  shake(): void
  light(on: boolean): void
  fullscreen(on: boolean): void
  exit(): void
  restart(): void
  /** A box over the app. Resolves to the name of the button. */
  box(title: string, text: string, buttons: [string, string][], input?: string): Promise<{ button: string; text: string }>
  toast(title: string, text: string, actions: [string, string][], tap: (action: string | null) => void): void
  screen(): HTMLElement
}

const base64 = (bytes: Uint8Array) => {
  let out = ""
  for (let i = 0; i < bytes.length; i += 32768) out += String.fromCharCode(...bytes.subarray(i, i + 32768))
  return btoa(out)
}

/** Files of the person's own computer: the browser only gives those they choose. */
function choose(accept: string[], multiple: boolean): Promise<{ name: string; b64: string }[]> {
  return new Promise((resolve) => {
    const input = document.createElement("input")
    Object.assign(input, { type: "file", multiple, accept: accept.map((a) => (a.includes("/") ? a : `.${a}`)).join(",") })
    input.oncancel = () => resolve([])
    input.onchange = async () => resolve(await Promise.all([...input.files!].map(async (f) => ({ name: f.name, b64: base64(new Uint8Array(await f.arrayBuffer())) }))))
    input.click()
  })
}

export function download(name: string, data: Uint8Array | string) {
  const bytes = typeof data === "string" ? Uint8Array.from(atob(data), (c) => c.charCodeAt(0)) : data
  const a = document.createElement("a")
  a.href = URL.createObjectURL(new Blob([bytes as BlobPart]))
  a.download = name.replace(/[/\\]/g, "_")
  a.click()
  setTimeout(() => URL.revokeObjectURL(a.href), 10_000)
}

/** A picture for the camera: a sky, hills and the time. */
function photograph(): string {
  const c = document.createElement("canvas")
  c.width = 1200
  c.height = 900
  const g = c.getContext("2d")!
  const sky = g.createLinearGradient(0, 0, 0, 900)
  sky.addColorStop(0, "#5b9bd0")
  sky.addColorStop(1, "#ffe08a")
  g.fillStyle = sky
  g.fillRect(0, 0, 1200, 900)
  g.fillStyle = "#fff6d6"
  g.beginPath()
  g.arc(880, 300, 80, 0, 7)
  g.fill()
  for (const [color, top, step] of [["#4b7f8c", 560, 170], ["#2f5d62", 660, 120], ["#1d3b3f", 760, 90]] as const) {
    g.fillStyle = color
    g.beginPath()
    g.moveTo(0, 900)
    for (let x = 0; x <= 1200; x += 20) g.lineTo(x, top + Math.sin(x / step + top) * 50 + Math.sin(x / 47) * 12)
    g.lineTo(1200, 900)
    g.fill()
  }
  g.fillStyle = "#fff"
  g.font = "600 34px sans-serif"
  g.fillText(new Date().toLocaleString(), 40, 60)
  return c.toDataURL("image/jpeg", 0.85).split(",")[1]
}

const MODELS: Record<string, { model: string; version: string }> = {
  android: { model: "Pixel 10", version: "16" },
  ios: { model: "iPhone17,1", version: "26.0" },
}

let clipboard = ""
const streams = new Map<number, () => void>()
const opened = new Set<(event: object) => void>()

export function stopStreams() {
  for (const stop of streams.values()) stop()
  streams.clear()
  opened.clear()
}

/** `async for ... in sensors.watch(..)`: events until Python has enough. */
export function stream(stage: Stage, id: number, name: string, args: any) {
  const push = (event: unknown) => stage.toPython({ t: "device", id, event: JSON.stringify(event) })
  const every = (ms: number, make: () => unknown) => {
    push(make())
    const timer = setInterval(() => push(make()), ms)
    streams.set(id, () => clearInterval(timer))
  }
  if (name === "pywui-location.watch") {
    every(Math.max(500, args.interval ?? 1000), () => ({ latitude: senses.latitude, longitude: senses.longitude, accuracy: 8, time: Date.now() / 1000, altitude: 35, speed: 0 }))
  } else if (name === "pywui-sensors.watch") {
    const shiver = () => (Math.random() - 0.5) * 0.004
    every(Math.max(16, 1000 / (args.rate ?? 30)), () => {
      const { x, y, z } = senses
      if (args.kind === "light") return [320]
      if (args.kind === "pressure") return [1013.2]
      if (args.kind === "proximity") return [5]
      if (args.kind === "gyroscope") return [x + shiver(), y + shiver(), z + shiver()]
      if (args.kind === "magnetometer") return [22, 5, -41]
      return [x * 4 + shiver(), y * 4 + shiver(), 9.81 - Math.abs(x) - Math.abs(y)]
    })
  } else if (name === "pywui-notification.opened") {
    opened.add(push)
    streams.set(id, () => opened.delete(push))
  } else if (!["pywui-share-target.received", "pywui-audio.changes", "pywui-background.due"].includes(name)) {
    stage.log("warn", `The studio has no ${name.replace("pywui-", "")}: nothing will come from it.\n`)
  }
}

export function unstream(id: number) {
  streams.get(id)?.()
  streams.delete(id)
}

function notify(stage: Stage, args: any) {
  const actions = Object.entries((args.actions ?? {}) as Record<string, string>)
  stage.toast(String(args.title ?? ""), String(args.body ?? ""), actions, (action) => {
    for (const push of opened) push({ id: args.id ?? 0, action, data: args.data ?? null })
  })
}

/** What Python asks: the phone, dialogs, files. The answer is JSON. */
export async function answer(stage: Stage, name: string, args: any): Promise<unknown> {
  const yes = async (title: string, text: string, ok = "Allow", no = "Don't allow") => (await stage.box(title, text, [["no", no], ["yes", ok]])).button === "yes"
  switch (name) {
    case "pick": return choose(args.filter ?? [], !!args.multiple)
    case "save": {
      const { button, text } = await stage.box("Save as", "It goes to the downloads of this browser.", [["no", "Cancel"], ["yes", "Save"]], args.name ?? "file.txt")
      return button === "yes" ? text : null
    }
    case "saved": return download(args.name, args.b64)
    case "message": return (await stage.box(args.title ?? stage.app().name, args.message, args.ask ? [["no", "No"], ["yes", "Yes"]] : [["yes", "OK"]])).button === "yes"
    case "device.info": return { ...(MODELS[stage.system()] ?? { model: "computer", version: "" }), system: stage.system() === "ios" ? "iOS" : "Android", language: navigator.language }
    case "device.battery": return { level: senses.level, charging: senses.charging }
    case "device.network": return senses.network === "none" ? null : senses.network
    case "device.vibrate": return navigator.vibrate?.(args.milliseconds), stage.shake()
    case "device.torch": return stage.light(!!args.on)
    case "device.keepAwake": case "background.requestPermission": return true
    case "device.share": {
      const { button } = await stage.box("Share", args.path ?? args.text ?? "", [["no", "Cancel"], ["copy", args.path ? "Download" : "Copy"]])
      if (button === "copy") args.b64 ? download(args.path, args.b64) : await navigator.clipboard.writeText(args.text ?? "").catch(() => {})
      return null
    }
    case "notification.requestPermission": case "location.permission": case "biometric.available": return true
    case "notification.show": return notify(stage, args), true
    case "notification.cancel": case "files.show": return null
    case "camera.capture": {
      if (args.video) throw new Error("the studio only takes pictures")
      const { button } = await stage.box("Camera", "This phone is a drawing. Take its picture, or give it one of yours.", [["no", "Cancel"], ["file", "Choose a file"], ["yes", "Take the picture"]])
      if (button === "yes") return photograph()
      return button === "file" ? ((await choose(["image/*"], false))[0]?.b64 ?? null) : null
    }
    case "scanner.scan": {
      const { button, text } = await stage.box("Scan a code", args.hint || "What the code says:", [["no", "Close"], ["yes", "Scan"]], senses.code)
      return button === "yes" ? { text, kind: args.kinds?.includes("qr") ? "qr" : (args.kinds?.[0] ?? "qr") } : null
    }
    case "biometric.authenticate": return yes(stage.system() === "ios" ? "Face ID" : "Fingerprint", args.reason, "It's me", "Cancel")
    case "sensors.available": return ["accelerometer", "gravity", "gyroscope", ...(stage.system() === "android" ? ["light"] : []), "magnetometer", "pressure", "proximity"]
    case "screen.bars": return stage.bars(args.color)
    case "screen.fullscreen": return stage.fullscreen(!!args.on)
    case "screen.orientation": return null
  }
  throw new Error("the studio doesn't have this")
}

/** What the page of the app asks of Tauri, through `pywui/dialog`, `pywui/opener`... */
export async function native(stage: Stage, command: string, args: any): Promise<unknown> {
  const [, plugin, what] = command.match(/^plugin:([^|]+)\|(.+)$/) ?? ["", "", command]
  const app = stage.app()
  if (["dialog", "opener", "clipboard-manager", "notification", "os", "process", "fs", "http", "shell", "updater", "upload", "websocket", "autostart", "global-shortcut", "deep-link", "window-state", "positioner"].includes(plugin) && !app.plugins.includes(plugin)) {
    throw `${plugin}.${what} not allowed. Add [plugins.${plugin}] to app.toml`
  }
  const o = args.options ?? {}
  switch (`${plugin}|${what}`) {
    case "app|name": return app.name
    case "app|version": return app.version
    case "app|identifier": return app.identifier
    case "app|tauri_version": return "2"
    case "dialog|open": {
      const found = await choose((o.filters ?? []).flatMap((f: any) => f.extensions).filter((e: string) => e !== "*"), !!o.multiple)
      if (!found.length) return null
      stage.log("warn", "The page only gets the names of files here. Use `pywui.files.pick()` in Python to read them.\n")
      return o.multiple ? found.map((f) => f.name) : found[0].name
    }
    case "dialog|save": {
      const { button, text } = await stage.box(o.title ?? "Save as", "Python writes it among the files of the app.", [["no", "Cancel"], ["yes", "Save"]], String(o.defaultPath ?? "file.txt").split(/[/\\]/).pop())
      return button === "yes" ? `/data/home/Downloads/${text.replace(/[/\\]/g, "_")}` : null
    }
    case "dialog|message": {
      const custom = args.buttons
      const labels: [string, string][] = custom && typeof custom === "object" ? Object.values(custom).flat().map((b) => [String(b), String(b)]) : custom === "YesNo" ? [["No", "No"], ["Yes", "Yes"]] : custom === "OkCancel" ? [["Cancel", "Cancel"], ["Ok", "OK"]] : [["Ok", args.okButtonLabel ?? "OK"]]
      return (await stage.box(args.title ?? app.name, args.message, labels)).button
    }
    case "dialog|ask": return (await stage.box(args.title ?? app.name, args.message, [["no", args.noButtonLabel ?? "No"], ["yes", args.yesButtonLabel ?? "Yes"]])).button === "yes"
    case "dialog|confirm": return (await stage.box(args.title ?? app.name, args.message, [["no", args.cancelButtonLabel ?? "Cancel"], ["yes", args.okButtonLabel ?? "OK"]])).button === "yes"
    case "notification|is_permission_granted": return true
    case "notification|notify": return notify(stage, o)
    case "opener|open_url": {
      const url = String(args.url)
      if (!/^(https?|mailto|tel):/.test(url)) throw `not allowed to open ${url}`
      const { button } = await stage.box("Open in the browser?", url, [["no", "Stay here"], ["yes", "Open"]])
      if (button === "yes") window.open(url, "_blank", "noopener")
      return null
    }
    case "opener|open_path": case "opener|reveal_item_in_dir": return stage.log("info", `The app opens ${args.path ?? args.paths}\n`), null
    case "clipboard-manager|write_text": return (clipboard = String(args.text ?? args.data?.plainText?.text ?? "")), navigator.clipboard.writeText(clipboard).catch(() => {}), null
    case "clipboard-manager|read_text": return clipboard
    case "clipboard-manager|clear": return (clipboard = ""), null
    case "os|locale": return navigator.language
    case "os|hostname": return "studio"
    case "process|exit": return stage.exit(), null
    case "process|restart": return stage.restart(), null
    case "updater|check": return null
    case "deep-link|get_current": return null
    case "window|set_title": return stage.title(String(args.value)), null
    case "window|set_fullscreen": return stage.fullscreen(!!args.value), null
    case "window|close": case "window|destroy": return stage.exit(), null
  }
  if (plugin === "path") {
    if (what === "resolve_directory") return "/data/home"
    if (what === "join" || what === "resolve") return args.paths.join("/").replace(/\/+/g, "/")
    if (what === "basename") return String(args.path).split("/").pop()
    if (what === "dirname") return String(args.path).split("/").slice(0, -1).join("/")
    if (what === "extname") return String(args.path).split(".").pop()
    if (what === "normalize") return args.path
  }
  if (plugin === "window" || plugin === "webview" || plugin === "app") return what.startsWith("is_") ? false : what === "scale_factor" ? 1 : what === "theme" ? "light" : null
  throw `the studio doesn't have ${plugin ? `${plugin}.${what}` : command}`
}
