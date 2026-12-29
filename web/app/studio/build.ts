// The app as installers, built by GitHub's machines in a repository of whoever wrote it. The recipe
// is public/studio/build.yml; this site only passes the requests on (build.blood).
import { strToU8, zipSync } from "fflate"
import { renderSVG } from "uqr"
import { download } from "./device"
import { h, sure } from "./ui"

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
/** What is remembered of a project: its repository, and the last build. */
interface Kept { repo: string; head?: string; run?: number; version?: string; systems?: string[]; private?: boolean }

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
const OLD = ["3ba8243864cd0588c8a549e07fee2505094d33d0"]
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
  const read = () => { try { kept = JSON.parse(localStorage.getItem(KEY(studio.id())) ?? "null") } catch { kept = null } }
  const keep = (k: Kept) => { kept = k; try { localStorage.setItem(KEY(studio.id()), JSON.stringify(k)) } catch { /* it lasts as long as the page, then */ } }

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
  const dialog = h("dialog", { class: "to-phone build", "aria-labelledby": "build-title" }, h("h2", { id: "build-title" }, "Build the app"), body, now)
  const say = (text: string, kind = "") => { now.hidden = !text; now.textContent = text; now.dataset.kind = kind }
  const close = () => h("button", { type: "button", onclick: () => dialog.close() }, "Close")
  const mark = (state?: string) => { if (state) studio.button.dataset.state = state; else delete studio.button.dataset.state }

  async function draw() {
    say("")
    if (!signed) return signIn()
    body.replaceChildren(h("p", { class: "soft" }, "Asking GitHub."))
    try {
      login ||= (await github("GET", "user")).login
      const { installations } = await github("GET", "user/installations?per_page=100")
      const mine = installations.find((i: any) => i.account?.login === login)
      if (!mine) return install()
      if (mine.suspended_at) throw new Error("The app Pywui Studio is suspended in your account: allow it again at GitHub, in Settings, Applications.")
      if (kept?.run) return progress()
      return await form(mine)
    } catch (e) { return failed(e) }
  }
  function failed(e: unknown) {
    if (e instanceof Answer && e.status === 401) { signIn(); return say(e.message, "bad") }
    body.replaceChildren(h("div", { class: "end" }, close(), h("button", { type: "button", class: "first", onclick: () => void draw() }, "Try again")))
    say((e as Error).message, "bad")
  }
  function signIn() {
    body.replaceChildren(
      h("p", null, "Installers for Windows, macOS and Linux, and an app for Android, without a computer set up: GitHub's machines build them, in a repository of your own."),
      h("p", { class: "soft" }, "Your project stays in this browser while you sign in. This site passes your requests on and keeps no key to your account; the one in your browser ends after eight hours."),
      h("div", { class: "end" }, close(), h("a", { class: "button first", href: "/build/github" }, "Continue with GitHub")))
  }
  function install() {
    body.replaceChildren(
      h("p", null, `One step more, ${login}: say which repositories Pywui Studio may use. For a start, choose `, h("b", null, "Only select repositories"), " and any one of yours. It adds those that it creates itself."),
      h("p", { class: "soft" }, "It asks to administer them because creating a repository needs that. It never deletes one."),
      h("div", { class: "end" }, close(), h("a", { class: "button first", href: "/build/github?install" }, "Choose at GitHub")))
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
      keyPart.replaceChildren(h("p", null, "Android wants each app signed with a key of its own. Without one you get an app to try, which can't be updated later."), make)
    }
    android.onchange = drawKey
    drawKey()
    const go = h("button", { class: "first" }, "Build")
    const ask = h("form", { onsubmit: (e: Event) => {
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
      h("p", { class: "soft" }, "Windows and macOS warn about an app without a paid certificate; people can open it all the same."),
      h("div", { class: "end" }, close(), go))
    body.replaceChildren(ask)
  }

  // ── Starting one ──
  interface Order { repo: string; private: boolean; systems: string[]; key: { store: Uint8Array; password: string } | null; installation: any }
  async function start(order: Order) {
    if (busy) return
    busy = true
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
      if (!kept) keep({ repo: there.full_name, private: there.private })

      const releases = (await absent(github("GET", `${repo}/releases?per_page=100`))) ?? []
      const version = next(setting("version") || "0.1.0", releases.map((r: any) => r.tag_name))
      if (version !== setting("version")) studio.write(toml(), (studio.files()[toml()] as string).replace(/^version\s*=\s*"[^"]*"/m, `version = "${version}"`))

      say(`Sending version ${version}.`)
      const head = await push(repo, branch, version)
      if (order.key) {
        say("Sending the key, sealed.")
        const { seal, b64 } = await import("./keys")
        const lock = await github("GET", `${repo}/actions/secrets/public-key`)
        for (const [name, value] of [["ANDROID_KEYSTORE", b64(order.key.store)], ["ANDROID_KEYSTORE_PASSWORD", order.key.password]]) await github("PUT", `${repo}/actions/secrets/${name}`, { encrypted_value: seal(value, lock.key), key_id: lock.key_id })
      }
      say("Starting the machines.")
      const run = await dispatch(repo, branch, order.systems, version)
      key = null
      keep({ repo: there.full_name, private: there.private, head, run, version, systems: order.systems })
      busy = false
      progress()
    } catch (e) {
      busy = false
      const text = (e as Error).message
      await draw()
      say(e instanceof Answer && e.status === 403 ? `GitHub refused: ${text}. Pywui Studio may not have ${order.repo} among its repositories yet: add it at github.com/settings/installations/${order.installation.id}.` : text, "bad")
    }
  }

  /** The project as one commit. What isn't of the project stays as it is in the repository. */
  async function push(repo: string, branch: string, version: string): Promise<string> {
    const ref = await github("GET", `${repo}/git/ref/heads/${branch}`)
    const parent = ref.object.sha
    const before = await github("GET", `${repo}/git/trees/${parent}?recursive=1`)
    const old = new Map<string, string>(before.tree.filter((t: any) => t.type === "blob").map((t: any) => [t.path, t.sha]))
    if (kept?.head && kept.head !== parent && !(await sure("The repository has changed", "Someone changed it since your last build. The files of this project take the place of those with the same names; the history keeps both.", "Go on"))) throw new Error("Nothing was sent.")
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
  function progress() {
    const k = kept!
    const rows = new Map(k.systems!.map((s) => [s, { state: h("span", { class: "soft" }, "Waiting for a machine"), files: h("div", { class: "files" }) }]))
    const told = new Set<string>(), shown = new Set<string>()
    let ready = 0
    const halt = h("button", { type: "button", onclick: async () => {
      halt.disabled = true
      try { await github("POST", `repos/${k.repo}/actions/runs/${k.run}/cancel`); wait.textContent = "Stopping." } catch (e) { halt.disabled = false; say((e as Error).message, "bad") }
      void look()
    } }, "Stop building")
    const foot = h("div", { class: "end" }, halt, close())
    const wait = h("p", { class: "soft" }, "It takes a few minutes, and goes on with this window closed.")
    body.replaceChildren(
      h("p", null, `Version ${k.version} of `, h("a", { href: `https://github.com/${k.repo}`, target: "_blank", rel: "noopener" }, k.repo), "."), wait,
      h("ul", { class: "targets" }, ...[...rows].map(([id, r]) => h("li", null, h("div", null, h("b", null, NAMES[id]), r.state), r.files))), foot)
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
          if (job.status === "completed" && job.conclusion === "failure" && !told.has(id)) { told.add(id); void why(id, job, r.files) }
        }
        const built = jobs.filter((j: any) => rows.has(j.name) && j.conclusion === "success").length
        if (built > ready || run.status === "completed") { await fill(); ready = built }
        if (run.status === "completed") return done(run, jobs)
        say("")
      } catch (e) {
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
    /** The files that are there so far. */
    async function fill() {
      const release = await absent(github("GET", `repos/${k.repo}/releases/tags/v${k.version}`))
      for (const asset of release?.assets ?? []) {
        const id = /\.(apk|aab)$/.test(asset.name) ? "android" : /\.exe$/.test(asset.name) ? "windows" : /\.(AppImage|deb)$/.test(asset.name) ? "linux" : /(x86_64|x64)[^/]*\.dmg$/.test(asset.name) ? "macos-intel" : "macos"
        const row = rows.get(id)
        if (!row || shown.has(asset.name) || asset.state !== "uploaded") continue
        shown.add(asset.name)
        const link = h("a", { class: "button", href: asset.browser_download_url, onclick: (e: Event) => { if (k.private) { e.preventDefault(); void fetched(asset).then((u) => { location.href = u }, (x) => say(x.message, "bad")) } } }, asset.name.split(".").pop()!.toLowerCase() === "aab" ? "For Google Play" : `Download .${asset.name.split(".").pop()}`)
        row.files.append(link, h("small", { class: "soft" }, `${(asset.size / 1e6).toFixed(0)} MB`))
        if (asset.name.endsWith(".apk")) row.files.append(h("button", { type: "button", onclick: (e: Event) => void onPhone(asset, e.currentTarget as HTMLElement) }, "Install on a phone"))
      }
    }
    function done(run: any, jobs: any[]) {
      wait.remove()
      mark(run.conclusion === "success" ? "here" : undefined)
      // before any job, there is only the run to say it: an account that can't pay, say
      if (!jobs.some((j) => j.steps?.length)) say("GitHub didn't give a machine. For a private repository, that is often the billing of the account: see github.com/settings/billing.", "bad")
      foot.replaceChildren(close(), h("button", { type: "button", class: "first", onclick: () => { keep({ repo: k.repo, head: k.head, private: k.private, systems: k.systems }); mark(); void draw() } }, "Build again"))
    }
    /** A file of a private repository, at an address that needs no signing in for a while. */
    const fetched = async (asset: any): Promise<string> => (await github("GET", `repos/${k.repo}/releases/assets/${asset.id}`)).location
    async function onPhone(asset: any, button: HTMLElement) {
      try {
        let url = asset.browser_download_url
        if (k.private) {
          const res = await fetch("/api/build", { method: "POST", body: JSON.stringify({ url: await fetched(asset) }) })
          if (!res.ok) throw new Error("The link could not be made. Try again.")
          url = (await res.json()).link
        }
        const code = h("div", { class: "qr" })
        code.innerHTML = renderSVG(url, { border: 1 })
        button.replaceWith(h("div", { class: "scan" }, code, h("p", null, "Scan it with the camera of the phone, and open the file. Android asks once if your browser may install apps.", ...(k.private ? [" The code works for ten minutes."] : []))))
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
      if (!busy) void draw()
    },
    /** Another project is open. */
    swapped() { clearTimeout(timer); key = null; read(); mark(kept?.run && signed ? "waiting" : undefined) },
    stop() { over = true; clearTimeout(timer); dialog.remove() },
  }
  return api
}
