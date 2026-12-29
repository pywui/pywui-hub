// The app as installers, built by GitHub's machines in a repository of whoever wrote it. The recipe
// is public/studio/build.yml; this site only passes the requests on (build.blood).
import { strToU8, zipSync } from "fflate"
import { renderSVG } from "uqr"
import { download } from "./device"
import { h, icon, sure, tool } from "./ui"

type File = string | { b64: string }
type Files = Record<string, File>
interface Studio {
  button: HTMLElement
  id(): string
  files(): Files
  /** The files that `Download` adds. */
  readme(): string
  write(name: string, text: string): void
  log(level: string, text: string): void
}
/** A file of a release. */
interface Asset { id: number; name: string; size: number; browser_download_url: string }
/** What is remembered of a project: its repository, the last build, and for each system the newest files. */
interface Kept { files?: Record<string, { version: string; list: Asset[] }>; repo: string; head?: string; run?: number; version?: string; systems?: string[]; private?: boolean }

const SYSTEMS = [
  ["windows", "Windows", "An installer, .exe"],
  ["macos", "macOS", "Apple Silicon, .dmg"],
  ["macos-intel", "macOS on Intel", "Older Macs, .dmg"],
  ["linux", "Linux", ".AppImage and .deb"],
  ["android", "Android", ".apk, and .aab for Google Play"],
] as const
const NAMES = Object.fromEntries(SYSTEMS.map(([id, name]) => [id, name])) as Record<string, string>
const RECIPE = ".github/workflows/build.yml"
/** Recipes of before, as Git knows them: who didn't change one gets the new one. */
const OLD = ["3ba8243864cd0588c8a549e07fee2505094d33d0", "8336b3fcc67057dcb2c96918bd391f0973eaac80"]
const KEY = (id: string) => `studio.build.${id}`

class Answer extends Error { constructor(public status: number, message: string) { super(message) } }

/** The end of a log that says why: what the step printed before its error, without the times. */
export function reason(log: string): string {
  const lines = log.split("\n").map((l) => l.replace(/^﻿?\d{4}-\d\d-\d\dT[\d:.]+Z ?/, "").replace(/\x1b\[[\d;]*m/g, ""))
  const at = lines.findIndex((l) => l.startsWith("##[error]"))
  const end = at < 0 ? lines.length : at + 1
  const from = lines.lastIndexOf("##[endgroup]", end)
  return lines.slice(Math.max(from, end - 30, 0), end).filter((l) => !/^##\[(group|endgroup|debug)\]/.test(l) && l.trim()).map((l) => l.replace(/^##\[error\]/, "")).join("\n")
}

/** `0.1.3` after `0.1.2`; the first that isn't taken. */
export function next(version: string, taken: string[]): string {
  const m = version.match(/^(\d+)\.(\d+)\.(\d+)$/)
  if (!m) return version
  let patch = Number(m[3])
  while (taken.includes(`v${m[1]}.${m[2]}.${patch}`)) patch++
  return `${m[1]}.${m[2]}.${patch}`
}

export function builder(studio: Studio) {
  let on = false, signed = false, busy = false, over = false, timer = 0
  let login = "", kept: Kept | null = null
  // saved by its owner already: it has to outlive a build that didn't start
  let key: { store: Uint8Array; password: string } | null = null
  let of = ""
  const read = () => { of = studio.id(); try { kept = JSON.parse(localStorage.getItem(KEY(studio.id())) ?? "null") } catch { kept = null } }
  /** `id`: someone may have opened another project meanwhile. */
  const keep = (k: Kept, id = studio.id()) => { if (id === studio.id()) kept = k; try { localStorage.setItem(KEY(id), JSON.stringify(k)) } catch { /* it lasts as long as the page, then */ } }

  async function github<T = any>(method: string, path: string, body?: unknown): Promise<T> {
    const res = await fetch(`/api/github/${path}`, { method, body: body === undefined ? undefined : JSON.stringify(body) })
    if (res.status === 401) { signed = false; throw new Answer(401, "You are no longer signed in to GitHub.") }
    const text = await res.text()
    let got: any = null
    try { got = JSON.parse(text) } catch { /* nothing to read */ }
    if (!res.ok) throw new Answer(res.status, got?.errors?.[0]?.message ?? got?.message ?? (res.status === 502 ? "GitHub doesn't answer. Try again." : `GitHub answered ${res.status}.`))
    return got
  }
  const absent = <T,>(work: Promise<T>) => work.catch((e) => { if (e instanceof Answer && e.status === 404) return null; throw e })

  // ── The project ──
  const toml = () => Object.keys(studio.files()).find((n) => /^src-python\/[^/]+\/app\.toml$/.test(n)) ?? ""
  const setting = (name: string) => { const t = studio.files()[toml()]; return typeof t === "string" ? t.match(new RegExp(`^${name}\\s*=\\s*"([^"]*)"`, "m"))?.[1] ?? "" : "" }
  const project = () => { const t = studio.files()["pyproject.toml"]; return (typeof t === "string" && t.match(/^name\s*=\s*"([\w.-]+)"/m)?.[1]) || "my-app" }

  // ── What is seen ──
  const body = h("div", { class: "build-body" })
  const now = h("p", { class: "now", role: "status", hidden: true })
  // outside of what scrolls, so its buttons are always in reach
  const foot = h("div", { class: "end" })
  const dialog = h("dialog", { class: "to-phone build", "aria-labelledby": "build-title" },
    h("div", { class: "build-head" }, h("h2", { id: "build-title" }, "Build the app"), tool("close", "Close", () => dialog.close())), body, now, foot)
  /** The build that is on the screen, to show it again at once. */
  let shownRun: Kept | null = null
  function show(content: Node[], ...buttons: Node[]) { shownRun = null; body.replaceChildren(...content); body.scrollTop = 0; foot.replaceChildren(...buttons) }
  const say = (text: string, kind = "") => { now.hidden = !text; now.textContent = text; now.dataset.kind = kind }
  const close = () => h("button", { type: "button", onclick: () => dialog.close() }, "Close")
  const mark = (state?: string) => { if (state) studio.button.dataset.state = state; else delete studio.button.dataset.state }

  /** `again`: what to build next, also when there is a build to look at. */
  async function draw(again = false) {
    say("")
    if (!signed) return signIn()
    // what is known already shows at once
    if (kept?.run && !again) return progress()
    show([h("p", { class: "soft" }, "Asking GitHub.")], close())
    try {
      login ||= (await github("GET", "user")).login
      const { installations } = await github("GET", "user/installations?per_page=100")
      const mine = installations.find((i: any) => i.account?.login === login)
      if (!mine) return install()
      if (mine.suspended_at) throw new Error("The app Pywui Studio is suspended in your account: allow it again at GitHub, in Settings, Applications.")
      return await form(mine)
    } catch (e) { return failed(e) }
  }
  function failed(e: unknown) {
    if (e instanceof Answer && e.status === 401) { signIn(); return say(e.message, "bad") }
    show([], close(), h("button", { type: "button", class: "first", onclick: () => void draw() }, "Try again"))
    say((e as Error).message, "bad")
  }
  function signIn() {
    show([
      h("p", null, "Installers for Windows, macOS and Linux, and an app for Android, without a computer set up: GitHub's machines build them, in a repository of your own."),
      h("p", { class: "soft" }, "Your project stays in this browser while you sign in. This site passes your requests on and keeps no key to your account; the one in your browser ends after eight hours.")],
      close(), h("a", { class: "button first", href: "/build/github" }, "Continue with GitHub"))
  }
  function install() {
    show([
      h("p", null, `One step more, ${login}: say which repositories Pywui Studio may use. For a start, choose `, h("b", null, "Only select repositories"), " and any one of yours. It adds those that it creates itself."),
      h("p", { class: "soft" }, "It asks to administer them because creating a repository needs that. It never deletes one.")],
      close(), h("a", { class: "button first", href: "/build/github?install" }, "Choose at GitHub"))
  }

  // ── Before a build ──
  async function form(installation: any) {
    const wanted = h("input", { value: kept?.repo.split("/")[1] ?? project(), "aria-label": "Repository", pattern: "[A-Za-z0-9._\\-]{1,90}", required: true, spellcheck: "false", autocapitalize: "none", disabled: !!kept })
    const open = h("input", { type: "radio", name: "seen", value: "public", required: true })
    const shut = h("input", { type: "radio", name: "seen", value: "private" })
    const boxes = SYSTEMS.map(([id, name, what]) => {
      const box = h("input", { type: "checkbox", value: id, checked: kept?.systems ? kept.systems.includes(id) : id !== "macos-intel" })
      return { id, box, row: h("label", { class: "check" }, box, h("span", null, h("b", null, name), h("small", null, what))) }
    })
    const keyPart = h("div", { class: "signing" })
    const has = kept ? !!(await absent(github("GET", `repos/${kept.repo}/actions/secrets?per_page=100`)))?.secrets?.some((s: any) => s.name === "ANDROID_KEYSTORE") : false
    const android = boxes.find((b) => b.id === "android")!.box
    const drawKey = () => {
      keyPart.hidden = !android.checked
      if (has) return keyPart.replaceChildren(h("p", { class: "soft" }, "Android: signed with the key of this app."))
      if (key) return keyPart.replaceChildren(h("p", null, "The key is made, and saved in your downloads. ", h("b", null, "Keep that file"), ": without it, nobody who has the app can get an update."))
      const make = h("button", { type: "button", onclick: async () => {
        make.disabled = true
        make.textContent = "Making the key"
        try {
          const { androidKey } = await import("./keys")
          const title = setting("productName") || project()
          const made = await androidKey(title)
          const text = `The key of the Android app "${title}".\n\nEvery update has to be signed with it. Whoever has it can publish one in your name: keep it safe,\nand never in the repository.\n\nFile: upload.keystore\nAlias: upload\nPassword: ${made.password}\n\nTo build on your own computer: https://pywui.vercel.app/guide/android-publish\n`
          download(`${project()}-android-key.zip`, zipSync({ "upload.keystore": made.store, "READ ME.txt": strToU8(text) }))
          key = made
        } catch (e) { say(`The key could not be made: ${(e as Error).message}`, "bad") }
        drawKey()
      } }, "Make the key and save it")
      keyPart.replaceChildren(h("p", null, "Android wants each app signed with a key of its own."), h("ul", null,
        h("li", null, h("b", null, "With a key"), ": the real app. New versions install over it, and Google Play takes it."),
        h("li", null, h("b", null, "Without"), ": an app to try. It can't be updated: it has to be removed from the phone, with its data, before the next version.")), make)
    }
    android.onchange = drawKey
    drawKey()
    const go = h("button", { class: "first", form: "build-form" }, "Build")
    const ask = h("form", { id: "build-form", onsubmit: (e: Event) => {
      e.preventDefault()
      const systems = boxes.filter((b) => b.box.checked).map((b) => b.id as string)
      if (!systems.length) return say("Choose at least one system.", "bad")
      void start({ repo: kept?.repo ?? `${login}/${wanted.value.trim()}`, private: kept ? !!kept.private : shut.checked, systems, key, installation })
    } },
      h("label", { class: "field" }, h("span", null, "Repository"), h("span", { class: "repo" }, `${login}/`, wanted)),
      ...(kept ? [] : [h("fieldset", null, h("legend", null, "Who can see the code"),
        h("label", { class: "check" }, open, h("span", null, h("b", null, "Everyone"), h("small", null, "Public. Building is free."))),
        h("label", { class: "check" }, shut, h("span", null, h("b", null, "Only you"), h("small", null, "Private. It uses the minutes of your GitHub account, and macOS uses them ten times as fast."))))]),
      h("fieldset", null, h("legend", null, "Build for"), ...boxes.map((b) => b.row)),
      keyPart,
      h("p", { class: "soft" }, "Windows and macOS warn about an app without a paid certificate; people can open it all the same."))
    show([ask], kept?.run ? h("button", { type: "button", onclick: () => void draw() }, "Back") : close(), go)
  }

  // ── Starting one ──
  interface Order { repo: string; private: boolean; systems: string[]; key: { store: Uint8Array; password: string } | null; installation: any }
  async function start(order: Order) {
    if (busy) return
    busy = true
    const id = studio.id(), before = kept
    foot.replaceChildren(close(), h("button", { type: "button", class: "first", disabled: true }, "Starting"))
    body.querySelectorAll<HTMLButtonElement | HTMLInputElement>("button, input").forEach((b) => { b.disabled = true })
    try {
      say("Preparing the repository.")
      const repo = `repos/${order.repo}`
      let there = await absent(github("GET", repo))
      if (!there) {
        there = await github("POST", "user/repos", { name: order.repo.split("/")[1], private: order.private, auto_init: true, description: `${setting("productName") || project()}, made in Pywui Studio` })
      } else if (!kept) {
        // never into a repository that has something else
        const recipe = await absent(github("GET", `${repo}/contents/${RECIPE}`))
        if (!recipe || !atob(recipe.content.replace(/\s/g, "")).includes("Pywui Studio")) throw new Error(`You already have ${order.repo}, with something else in it. Choose another name.`)
        if (!(await sure("Use this repository?", `${order.repo} was made by the studio. The files of this project take the place of those with the same names.`, "Use it"))) throw new Error("Nothing was changed.")
      }
      const branch = there.default_branch ?? "main"
      same(id)
      if (!kept) keep({ repo: there.full_name, private: there.private })

      const releases = (await absent(github("GET", `${repo}/releases?per_page=100`))) ?? []
      same(id)
      const version = next(setting("version") || "0.1.0", releases.map((r: any) => r.tag_name))
      if (version !== setting("version")) studio.write(toml(), (studio.files()[toml()] as string).replace(/^version\s*=\s*"[^"]*"/m, `version = "${version}"`))

      say(`Sending version ${version}.`)
      const head = await push(repo, branch, version, id)
      if (order.key) {
        say("Sending the key, sealed.")
        const { seal, b64 } = await import("./keys")
        const lock = await github("GET", `${repo}/actions/secrets/public-key`)
        for (const [name, value] of [["ANDROID_KEYSTORE", b64(order.key.store)], ["ANDROID_KEYSTORE_PASSWORD", order.key.password]]) await github("PUT", `${repo}/actions/secrets/${name}`, { encrypted_value: seal(value, lock.key), key_id: lock.key_id })
      }
      say("Starting the machines.")
      const run = await dispatch(repo, branch, order.systems, version)
      key = null
      keep({ repo: there.full_name, private: there.private, head, run, version, systems: order.systems, files: before?.files }, id)
      busy = false
      void draw()
    } catch (e) {
      busy = false
      const text = (e as Error).message
      await draw(true)
      say(e instanceof Answer && e.status === 403 ? `GitHub refused: ${text}. Pywui Studio may not have ${order.repo} among its repositories yet: add it at github.com/settings/installations/${order.installation.id}.` : text, "bad")
    }
  }

  /** The files would be those of another project. */
  const same = (id: string) => { if (studio.id() !== id) throw new Error("Another project was opened before this one was sent. Build it again from there.") }

  /** The project as one commit. What isn't of the project stays as it is in the repository. */
  async function push(repo: string, branch: string, version: string, id: string): Promise<string> {
    const ref = await github("GET", `${repo}/git/ref/heads/${branch}`)
    const parent = ref.object.sha
    const before = await github("GET", `${repo}/git/trees/${parent}?recursive=1`)
    const old = new Map<string, string>(before.tree.filter((t: any) => t.type === "blob").map((t: any) => [t.path, t.sha]))
    if (kept?.head && kept.head !== parent && !(await sure("The repository has changed", "Someone changed it since your last build. The files of this project take the place of those with the same names; the history keeps both.", "Go on"))) throw new Error("Nothing was sent.")
    same(id)
    const files: Files = { ...studio.files() }
    if (!old.has("README.md") || old.size < 3) files["README.md"] ??= studio.readme()
    // the recipe is theirs to change: it comes from here once, and again as long as they don't
    if (!old.has(RECIPE) || OLD.includes(old.get(RECIPE)!)) files[RECIPE] = await (await fetch("/studio/build.yml")).text()
    const tree: object[] = []
    for (const [path, file] of Object.entries(files)) {
      if (typeof file === "string") tree.push({ path, mode: "100644", type: "blob", content: file })
      else tree.push({ path, mode: "100644", type: "blob", sha: (await github("POST", `${repo}/git/blobs`, { content: file.b64, encoding: "base64" })).sha })
    }
    // what is gone from the project goes there too, but only where the project lives
    for (const path of old.keys()) if (!(path in files) && /^(src|src-python|public|tests)\//.test(path)) tree.push({ path, mode: "100644", type: "blob", sha: null })
    const made = await github("POST", `${repo}/git/trees`, { base_tree: before.sha, tree })
    if (made.sha === before.sha) return parent
    const commit = await github("POST", `${repo}/git/commits`, { message: `Version ${version}, from Pywui Studio`, tree: made.sha, parents: [parent] })
    await github("PATCH", `${repo}/git/refs/heads/${branch}`, { sha: commit.sha })
    return commit.sha
  }

  async function dispatch(repo: string, branch: string, systems: string[], version: string): Promise<number> {
    // GitHub needs a moment to see a new recipe
    for (let i = 0; ; i++) {
      try {
        const got = await github("POST", `${repo}/actions/workflows/build.yml/dispatches`, { ref: branch, inputs: { systems: systems.join(","), title: `Version ${version}` }, return_run_details: true })
        if (got?.workflow_run_id) return got.workflow_run_id
        break
      } catch (e) {
        if (!(e instanceof Answer) || ![404, 422].includes(e.status) || i === 9) throw e
        await new Promise((r) => setTimeout(r, 3000))
      }
    }
    for (let i = 0; i < 10; i++) {
      await new Promise((r) => setTimeout(r, 2000))
      const { workflow_runs } = await github("GET", `${repo}/actions/runs?event=workflow_dispatch&per_page=1`)
      if (workflow_runs[0]?.display_title === `Version ${version}`) return workflow_runs[0].id
    }
    throw new Error("GitHub didn't start. Look at the Actions tab of the repository.")
  }

  // ── While it builds ──
  const systemOf = (name: string) => (/\.(apk|aab)$/.test(name) ? "android" : /\.exe$/.test(name) ? "windows" : /\.(AppImage|deb)$/.test(name) ? "linux" : /(x86_64|x64)[^/]*\.dmg$/.test(name) ? "macos-intel" : "macos")

  function progress() {
    const k = kept!
    // those of before stay too: what can be downloaded doesn't go away because of a new build
    const ids = SYSTEMS.map(([id]) => id as string).filter((id) => k.systems?.includes(id) || k.files?.[id])
    const rows = new Map(ids.map((id) => [id, { state: h("span", { class: "soft" }, !k.systems?.includes(id) ? "Not in this build" : k.files?.[id]?.version === k.version ? "Built" : "Waiting for a machine"), files: h("div", { class: "files" }), why: h("div", { class: "why" }) }]))
    const told = new Set<string>()
    let ready = 0
    const halt = h("button", { type: "button", onclick: async () => {
      halt.disabled = true
      try { await github("POST", `repos/${k.repo}/actions/runs/${k.run}/cancel`); wait.textContent = "Stopping." } catch (e) { halt.disabled = false; say((e as Error).message, "bad") }
      void look()
    } }, "Stop building")
    const wait = h("p", { class: "soft" }, "It takes a few minutes, and goes on with this window closed.")
    show([
      h("p", null, `Version ${k.version} of `, h("a", { href: `https://github.com/${k.repo}`, target: "_blank", rel: "noopener" }, k.repo), "."), wait,
      h("ul", { class: "targets" }, ...[...rows].map(([id, r]) => h("li", null, h("div", { class: "target" }, h("b", null, NAMES[id]), r.state), r.files, r.why)))], halt, close())
    shownRun = k
    for (const id of ids) list(id)
    mark("waiting")

    async function look() {
      clearTimeout(timer)
      if (over || kept !== k) return
      try {
        const [run, { jobs }] = await Promise.all([github("GET", `repos/${k.repo}/actions/runs/${k.run}`), github("GET", `repos/${k.repo}/actions/runs/${k.run}/jobs?per_page=50`)])
        for (const [id, r] of rows) {
          const job = jobs.find((j: any) => j.name === id)
          if (job?.status === "queued" && Date.now() - Date.parse(job.created_at) > 180_000) r.state.textContent = id.startsWith("macos") ? "Waiting for one of GitHub's Macs" : "Still waiting for a machine"
          if (!job || job.status === "queued") continue
          const step = job.steps?.find((s: any) => s.status === "in_progress")
          r.state.textContent = job.status !== "completed" ? step?.name ?? "Working" : job.conclusion === "success" ? "Built" : job.conclusion === "cancelled" ? "Stopped" : "Failed"
          r.state.dataset.kind = job.conclusion === "success" ? "good" : job.status === "completed" ? "bad" : ""
          if (job.status === "completed" && job.conclusion === "failure" && !told.has(id)) { told.add(id); void why(id, job, r.why) }
        }
        const built = jobs.filter((j: any) => rows.has(j.name) && j.conclusion === "success").length
        if (built > ready || run.status === "completed") { await fill(); ready = built }
        if (run.status === "completed") return done(run, jobs)
        say("")
      } catch (e) {
        if (over || kept !== k) return
        if (e instanceof Answer && e.status === 401) return failed(e)
        if (e instanceof Answer && e.status === 404) { keep({ repo: k.repo, private: k.private, systems: k.systems }); mark(); return failed(new Error("This build is no longer at GitHub.")) }
        say((e as Error).message, "bad")
      }
      timer = window.setTimeout(look, document.hidden ? 30_000 : 6000)
    }
    async function why(id: string, job: any, place: HTMLElement) {
      place.replaceChildren(h("a", { href: job.html_url, target: "_blank", rel: "noopener" }, "The whole log"))
      const got = await github("GET", `repos/${k.repo}/actions/jobs/${job.id}/logs`).catch(() => null)
      if (!got?.log) return
      const text = h("pre", { tabindex: "0" }, reason(got.log))
      place.prepend(text)
      text.scrollTop = text.scrollHeight
      studio.log("error", `${NAMES[id]} was not built:\n${reason(got.log)}\n`)
    }
    /** The new files that are there so far take the place of the older ones. */
    async function fill() {
      const release = await absent(github("GET", `repos/${k.repo}/releases/tags/v${k.version}`))
      if (kept !== k) return
      const found: Record<string, Asset[]> = {}
      for (const { id, name, size, browser_download_url, state } of release?.assets ?? []) if (state === "uploaded") (found[systemOf(name)] ??= []).push({ id, name, size, browser_download_url })
      for (const [id, assets] of Object.entries(found)) {
        const old = k.files?.[id]
        if (old && old.version === k.version && old.list.map((a) => a.id).join() === assets.map((a) => a.id).join()) continue
        k.files = { ...k.files, [id]: { version: k.version!, list: assets } }
        list(id)
      }
      keep(k)
    }
    /** A line for each file, with what one can do with it at the right. */
    function list(id: string) {
      const has = k.files?.[id], place = rows.get(id)?.files
      if (!has || !place) return
      place.replaceChildren(...has.list.map((asset) => {
        const kind = asset.name.split(".").pop()!
        const what = kind === "aab" ? "For Google Play" : kind === "apk" ? (/_test\.apk$/.test(asset.name) ? "To try on a phone" : "For phones") : ""
        const save = h("a", { class: "tool", href: asset.browser_download_url, title: `Download ${asset.name}`, "aria-label": `Download ${asset.name}`, onclick: (e: Event) => { if (k.private) { e.preventDefault(); void fetched(asset).then((u) => { location.href = u }, (x) => say(x.message, "bad")) } } }, icon("download"))
        const line = h("div", { class: "file" }, h("span", null, h("b", null, `.${kind}`), h("small", null, [what, `${(asset.size / 1e6).toFixed(0)} MB`, ...(has.version === k.version ? [] : [`version ${has.version}`])].filter(Boolean).join(" · "))))
        if (kind === "apk") line.append(tool("qr", "Install on a phone, with a code", (e) => void onPhone(asset, line, e.currentTarget as HTMLElement), { "aria-expanded": "false" }))
        line.append(save)
        return line
      }))
    }
    function done(run: any, jobs: any[]) {
      wait.remove()
      mark(run.conclusion === "success" ? "here" : undefined)
      // before any job, there is only the run to say it: an account that can't pay, say
      if (!jobs.some((j) => j.steps?.length)) say("GitHub didn't give a machine. For a private repository, that is often the billing of the account: see github.com/settings/billing.", "bad")
      if (shownRun === k) foot.replaceChildren(close(), h("button", { type: "button", class: "first", onclick: () => void draw(true) }, "Build again"))
    }
    /** A file of a private repository, at an address that needs no signing in for a while. */
    const fetched = async (asset: Asset): Promise<string> => (await github("GET", `repos/${k.repo}/releases/assets/${asset.id}`)).location
    async function onPhone(asset: Asset, line: HTMLElement, button: HTMLElement) {
      const there = line.nextElementSibling
      if (there?.classList.contains("scan")) { there.remove(); return button.setAttribute("aria-expanded", "false") }
      try {
        let url = asset.browser_download_url
        if (k.private) {
          const res = await fetch("/api/build", { method: "POST", body: JSON.stringify({ url: await fetched(asset) }) })
          if (!res.ok) throw new Error("The link could not be made. Try again.")
          url = (await res.json()).link
        }
        if (line.nextElementSibling?.classList.contains("scan")) return
        const code = h("div", { class: "qr" })
        code.innerHTML = renderSVG(url, { border: 1 })
        const scan = h("div", { class: "scan" }, code, h("p", null, "Scan it with the camera of the phone, and open the file. Android asks once if your browser may install apps.", ...(k.private ? [" The code works for ten minutes."] : [])))
        line.after(scan)
        button.setAttribute("aria-expanded", "true")
        scan.scrollIntoView({ block: "nearest" })
      } catch (e) { say((e as Error).message, "bad") }
    }
    void look()
  }

  void fetch("/api/build").then((r) => r.json()).then((s) => {
    on = s.on
    signed = s.signed
    studio.button.hidden = !on
    read()
    if (on && signed && kept?.run) mark("waiting")
    const back = new URLSearchParams(location.search).get("build")
    if (on && back) {
      history.replaceState(null, "", location.pathname)
      api.open()
      if (back === "no") say("You weren't signed in. Try again.", "bad")
    }
  }).catch(() => {})
  const api = {
    open() {
      if (!on) return
      if (!dialog.isConnected) studio.button.closest(".studio")!.append(dialog)
      if (!dialog.open) dialog.showModal()
      if (!busy && !(shownRun && shownRun === kept)) void draw()
    },
    /** Another project is open. */
    swapped() { if (studio.id() === of) return; clearTimeout(timer); shownRun = null; key = null; read(); mark(kept?.run && signed ? "waiting" : undefined) },
    stop() { over = true; clearTimeout(timer); dialog.remove() },
  }
  return api
}
