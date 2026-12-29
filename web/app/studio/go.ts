// The app on a real phone, in Pywui Go. A page can't wait for a phone to connect, so the app goes
// through this site (go.blood): the studio leaves an archive there, and the phone takes it.
import { gzipSync, strToU8 } from "fflate"
import { renderSVG } from "uqr"
import { h } from "./ui"

type File = string | { b64: string }
interface About { app: string; frontend: string; icon: string; kotlin: boolean; session: { requirements: string[]; indexes: string[]; [key: string]: unknown } }
interface Studio {
  button: HTMLElement
  /** Whether the app runs here: what doesn't is no use on a phone. */
  ready(): boolean
  files(): Record<string, File>
  describe(): Promise<About>
  page(): Promise<Record<string, string>>
  log(level: string, text: string): void
}
interface Keys { token: string; owner: string; seq: number }

const APK = "https://pywui.vercel.app/guide/android-go"
const KEPT = "studio.go"
const bytes = (file: File) => (typeof file === "string" ? strToU8(file) : Uint8Array.from(atob(file.b64), (c) => c.charCodeAt(0)))

/** A tar archive, as Python's `tarfile` reads it. */
export function tar(files: Record<string, Uint8Array>): Uint8Array {
  const parts: Uint8Array[] = []
  const entry = (name: Uint8Array, content: Uint8Array, type: string) => {
    const head = new Uint8Array(512)
    const put = (at: number, text: string) => head.set(strToU8(text), at)
    head.set(name.subarray(0, 100))
    put(100, "0000644\0" + "0000000\0" + "0000000\0" + content.length.toString(8).padStart(11, "0") + "\0" + "00000000000\0" + "        " + type)
    put(257, "ustar  \0")
    put(148, head.reduce((a, b) => a + b, 0).toString(8).padStart(6, "0") + "\0 ")
    parts.push(head, content, new Uint8Array((512 - (content.length % 512)) % 512))
  }
  for (const [name, content] of Object.entries(files)) {
    const path = strToU8(name)
    // a longer name comes first, as the content of an entry of its own
    if (path.length > 100) entry(strToU8("././@LongLink"), new Uint8Array([...path, 0]), "L")
    entry(path, content, "0")
  }
  parts.push(new Uint8Array(1024))
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0))
  let at = 0
  for (const p of parts) { out.set(p, at); at += p.length }
  return out
}

/** The icon for the home screen: 432 pixels, with room around it. */
async function icon(file?: File): Promise<Uint8Array | null> {
  if (!file || typeof file === "string") return null
  try {
    const image = await createImageBitmap(new Blob([bytes(file) as BlobPart], { type: "image/png" }))
    const canvas = Object.assign(document.createElement("canvas"), { width: 432, height: 432 })
    const pen = canvas.getContext("2d")!
    pen.fillStyle = "#fff"
    pen.fillRect(0, 0, 432, 432)
    pen.drawImage(image, 39, 39, 354, 354)
    const blob = await new Promise<Blob | null>((done) => canvas.toBlob(done, "image/png"))
    return blob && new Uint8Array(await blob.arrayBuffer())
  } catch { return null }
}

const short = async (text: string) => [...new Uint8Array(await crypto.subtle.digest("SHA-256", strToU8(text) as BufferSource))].slice(0, 8).map((b) => b.toString(16).padStart(2, "0")).join("")

export function onPhone(studio: Studio) {
  let keys: Keys | null = null
  try { keys = JSON.parse(sessionStorage.getItem(KEPT) ?? "null") } catch { /* a new one, then */ }
  const keep = (k: Keys | null) => { keys = k; try { k ? sessionStorage.setItem(KEPT, JSON.stringify(k)) : sessionStorage.removeItem(KEPT) } catch { /* it only lasts as long as the page */ } }
  const headers = (k: Keys): Record<string, string> => ({ "X-Go-Token": k.token, "X-Go-Owner": k.owner })
  let runner: Promise<Record<string, string>> | null = null
  let sent = "", soon = 0, asking = 0, last = 0, phone = "", here = false, over = false
  let work: Promise<void> = Promise.resolve()

  // ── What is seen ──
  const qr = h("div", { class: "qr" })
  const now = h("p", { class: "now", role: "status" })
  const typed = h("code")
  const link = h("a", { class: "button", hidden: true }, "Open in Pywui Go")
  const dialog = h("dialog", { class: "to-phone", "aria-labelledby": "to-phone" },
    h("h2", { id: "to-phone" }, "On your Android phone"),
    h("div", { class: "two" }, qr, h("ol", null,
      h("li", null, "Install ", h("a", { href: APK, target: "_blank", rel: "noopener" }, "Pywui Go"), " 0.9 or newer, once."),
      h("li", null, "Open it, tap ", h("b", null, "Scan QR code"), ", and point at this one. Any network will do."),
      h("li", null, "Change something here: the phone follows. What the app prints is in the console."))),
    now, link,
    h("p", { class: "soft" }, "Without a camera, enter ", typed, ". Your app passes through this site, which deletes it a day after your last change. Who has the code can open it. There is no Pywui Go for iPhones yet."),
    h("form", { method: "dialog", class: "end" }, h("button", { type: "button", onclick: () => end() }, "Stop sharing"), h("button", { class: "first" }, "Done")))
  const say = (text: string, kind = "") => { now.textContent = text; now.dataset.kind = kind }
  function draw() {
    if (keys) studio.button.dataset.state = here ? "here" : "waiting"
    else delete studio.button.dataset.state
    const address = keys && `${location.hostname}:443/${keys.token}`
    typed.textContent = address ?? ""
    link.hidden = !address || !/Android/.test(navigator.userAgent)
    if (!address) return qr.replaceChildren("Preparing…")
    link.href = `pywui-go://${address}`
    // made here from the address, which has only plain letters
    if (qr.dataset.of !== address) { qr.innerHTML = renderSVG(`pywui-go://${address}`, { border: 1 }); qr.dataset.of = address }
  }
  const state = () => { if (keys) say(here ? `${phone} has the app.` : phone ? `${phone} had the app. Open Pywui Go again.` : "Waiting for the phone.", here ? "good" : "") }

  // ── Sending ──
  async function send() {
    const about = await studio.describe()
    if (about.kotlin) throw new Error("The app has Kotlin code of its own, which Pywui Go can't run.")
    runner ??= fetch("/studio/go.json").then((r) => { if (!r.ok) throw new Error("The studio could not be loaded whole. Try again."); return r.json() })
    const base = await runner.catch((e) => { runner = null; throw e })
    const page = await studio.page()
    const files: Record<string, Uint8Array> = {}
    const put = (name: string, file: File) => { files[`dev/${name}`] = bytes(file) }
    for (const [name, text] of Object.entries(base)) put(name, text)
    put("env.json", JSON.stringify({ PYWUI_APP: about.app, PYWUI_DEV: "1" }))
    const mine = studio.files()
    for (const [name, file] of Object.entries(mine)) {
      if (name.startsWith("src-python/")) put(name.slice(11), file)
      else if (name.startsWith("public/")) put(`${about.frontend}/${name.slice(7)}`, file)
    }
    for (const [name, text] of Object.entries(page)) put(`${about.frontend}/${name}`, text)
    const same = await short(JSON.stringify([about, mine, page]))
    if (same === sent && keys) return
    const seq = Math.max(Date.now(), (keys?.seq ?? 0) + 1)
    const { requirements, indexes } = about.session
    const session = { seq, site: await short(JSON.stringify([requirements, indexes])), ...about.session }
    const picture = await icon(mine[about.icon])
    const archive = gzipSync(tar({ "session.json": strToU8(JSON.stringify(session)), ...(picture ? { "icon.png": picture } : {}), ...files }))
    if (archive.length > 4_000_000) throw new Error(`The app is ${(archive.length / 1e6).toFixed(1)} MB, and 4 can pass. Leave out large files.`)
    if (over) return
    const res = await fetch("/api/go", { method: "POST", body: archive as BodyInit, headers: { "Content-Type": "application/gzip", "X-Go-Seq": String(seq), ...(keys ? headers(keys) : {}) } })
    if (!res.ok) throw new Error(res.status === 429 ? "That was often. Try again in a while." : res.status === 503 ? "Too many apps are on their way. Try again later." : `The site answered ${res.status}. Try again.`)
    const got = await res.json()
    if (got.token !== keys?.token) { last = 0; phone = ""; here = false }
    sent = same
    keep({ ...got, seq })
    draw()
    state()
    listen()
  }
  function push() {
    say(keys ? "Sending what changed." : "Building the app for the phone.")
    work = work.then(send).catch((e) => { const text = (e as Error).message; say(text, "bad"); if (!dialog.open) studio.log("error", `Not on the phone: ${text}\n`) })
  }

  // ── What the phone says ──
  function listen() {
    clearTimeout(asking)
    if (keys && !over) asking = window.setTimeout(hear, document.hidden ? 10_000 : 2000)
  }
  async function hear() {
    const k = keys
    if (!k) return
    try {
      const res = await fetch(`/api/go/news?after=${last}`, { headers: headers(k) })
      if (k !== keys) return
      if (res.status === 404) { keep(null); sent = ""; here = false; draw(); say("The code has ended.", "bad"); return }
      if (res.ok) {
        const news = await res.json()
        for (const { id, text } of news.lines) { last = id; studio.log(/^\S*(Error|Exception)\b/.test(text) ? "error" : "print", `${news.phone || "Phone"}: ${text}\n`) }
        const changed = news.here !== here || news.phone !== phone
        here = news.here
        phone = news.phone
        if (changed) { draw(); state() }
      }
    } catch { /* no network for a moment */ }
    listen()
  }

  async function end() {
    const k = keys
    keep(null)
    clearTimeout(asking)
    clearTimeout(soon)
    sent = phone = ""
    here = false
    draw()
    dialog.close()
    if (k) await fetch("/api/go", { method: "DELETE", headers: headers(k) }).catch(() => {})
  }

  draw()
  if (keys) listen()
  return {
    open() {
      if (!dialog.isConnected) studio.button.closest(".studio")!.append(dialog)
      draw()
      dialog.showModal()
      if (studio.ready()) push()
      else if (keys) state()
      else say("The app has to run here first. It is sent as soon as it does.")
    },
    /** The app runs with new code: those who have it get it. */
    changed() {
      if (!keys && !dialog.open) return
      clearTimeout(soon)
      soon = window.setTimeout(push, 1200)
    },
    stop() { over = true; clearTimeout(soon); clearTimeout(asking); dialog.remove() },
  }
}
