// The files of the project, as an editor shows them: folders that open, and names that are typed in place.
import { h, icon, tool } from "./ui"

export interface Project {
  names(): string[]
  /** Folders without a file yet. */
  folders(): string[]
  current(): string
  open(name: string): void
  create(name: string, folder: boolean): void
  /** `from` and `to` are files, or folders with all that is in them. */
  move(from: string, to: string, folder: boolean): void
  remove(name: string, folder: boolean): void
}

interface Row { path: string; name: string; folder: boolean; depth: number }
const MARKS: Record<string, [string, string]> = {
  py: ["py", "#3776ab"], ts: ["ts", "#3178c6"], tsx: ["tx", "#0e8fb3"], js: ["js", "#a68a00"], jsx: ["jx", "#0e8fb3"], css: ["#", "#7a5cc7"], html: ["<>", "#d1552b"], svg: ["◇", "#b7791f"],
  json: ["{}", "#8a7a1f"], toml: ["≡", "#9c4221"], md: ["M↓", "#4a7ba6"], png: ["▣", "#4d8f5b"], ico: ["▣", "#4d8f5b"], jpg: ["▣", "#4d8f5b"], webp: ["▣", "#4d8f5b"],
}
const parent = (path: string) => path.split("/").slice(0, -1).join("/")
const last = (path: string) => path.split("/").pop()!

export function tree(project: Project) {
  let opened = new Set<string>()
  let chosen = "" // the row that is selected: a file or a folder
  let editing: { kind: "file" | "folder" | "rename"; at: string } | null = null
  let remember = (_: string[]) => {}
  const list = h("div", { class: "tree", role: "tree", "aria-label": "Files" })
  const root = h("nav", { class: "side", "aria-label": "Files" },
    h("div", { class: "side-head" }, h("span", null, "Files"),
      tool("newFile", "New file", () => begin("file")), tool("newFolder", "New folder", () => begin("folder")), tool("collapse", "Close all folders", () => { opened.clear(); remember([]); draw() })),
    list)

  function rows(): Row[] {
    const kids = new Map<string, Map<string, boolean>>([["", new Map()]])
    const add = (path: string, folder: boolean) => {
      const up = parent(path)
      if (up && !kids.get(parent(up))?.has(up)) add(up, true)
      if (!kids.has(up)) kids.set(up, new Map())
      kids.get(up)!.set(path, folder)
      if (folder && !kids.has(path)) kids.set(path, new Map())
    }
    for (const f of project.folders()) add(f, true)
    for (const n of project.names()) add(n, false)
    const out: Row[] = []
    const walk = (up: string, depth: number) => {
      const here = [...kids.get(up)!].sort(([a, x], [b, y]) => Number(y) - Number(x) || last(a).localeCompare(last(b)))
      for (const [path, folder] of here) {
        out.push({ path, name: last(path), folder, depth })
        if (folder && opened.has(path)) walk(path, depth + 1)
      }
    }
    walk("", 0)
    return out
  }
  const isFolder = (path: string) => project.folders().includes(path) || project.names().some((n) => n.startsWith(`${path}/`))

  function toggle(path: string, on = !opened.has(path)) {
    if (on) opened.add(path)
    else opened.delete(path)
    remember([...opened])
    draw()
  }
  function begin(kind: "file" | "folder" | "rename", at = chosen) {
    if (kind !== "rename") {
      if (at && !isFolder(at)) at = parent(at)
      if (at) opened.add(at)
    } else if (!at) return
    editing = { kind, at }
    draw()
  }
  function field(depth: number) {
    const { kind, at } = editing!
    const input = h("input", { class: "name", value: kind === "rename" ? last(at) : "", "aria-label": kind === "rename" ? `New name of ${last(at)}` : `Name of the new ${kind}`, spellcheck: "false", autocapitalize: "off", autocomplete: "off" })
    const base = kind === "rename" ? parent(at) : at
    const wrong = () => {
      const name = input.value.trim()
      const path = base ? `${base}/${name}` : name
      if (!name) return "Give it a name"
      if (!name.split("/").every((p) => p && p !== "." && p !== ".." && !/[\\:*?"<>|]/.test(p))) return "A name can't have these characters"
      if (path !== at && (project.names().includes(path) || isFolder(path))) return "There already is one with that name"
      return ""
    }
    let done = false
    const end = (keep: boolean) => {
      if (done) return
      if (keep && wrong()) { if (input.value.trim()) { input.title = wrong(); input.setAttribute("aria-invalid", "true"); return } keep = false }
      done = true
      editing = null
      const path = base ? `${base}/${input.value.trim()}` : input.value.trim()
      if (!keep || path === at) { draw(); if (keep) focus(at); return }
      if (kind === "rename") {
        const folder = isFolder(at)
        if (folder) opened = new Set([...opened].map((o) => (o === at || o.startsWith(`${at}/`) ? path + o.slice(at.length) : o)))
        chosen = path
        project.move(at, path, folder)
      } else {
        chosen = path
        project.create(path, kind === "folder")
      }
      remember([...opened])
      reveal(path)
    }
    input.oninput = () => { input.toggleAttribute("aria-invalid", false); input.title = "" }
    input.onkeydown = (e) => {
      e.stopPropagation()
      if (e.key === "Enter") end(true)
      else if (e.key === "Escape") end(false)
    }
    input.onblur = () => { end(true); if (!done) { done = true; editing = null; draw() } }
    const row = h("div", { class: "row typing", style: `--depth: ${depth}` }, h("span", { class: "twist" }), mark(kind === "folder" || (kind === "rename" && isFolder(at)), input.value), input)
    queueMicrotask(() => {
      input.focus()
      const dot = kind === "rename" && !isFolder(at) ? input.value.lastIndexOf(".") : -1
      input.setSelectionRange(0, dot > 0 ? dot : input.value.length)
    })
    return row
  }
  function mark(folder: boolean, name: string) {
    if (folder) return h("i", { class: "mark folder", "aria-hidden": "true" })
    const [text, color] = MARKS[name.split(".").pop()!] ?? ["·", "var(--soft)"]
    return h("i", { class: "mark", "aria-hidden": "true", style: `color: ${color}` }, text)
  }

  function draw() {
    const all = rows()
    const out: Node[] = []
    const top = list.scrollTop
    if (editing && editing.kind !== "rename" && !editing.at) out.push(field(0))
    const focusable = all.some((r) => r.path === chosen) ? chosen : (all.find((r) => r.path === project.current())?.path ?? all[0]?.path)
    for (const r of all) {
      if (editing?.kind === "rename" && editing.at === r.path) { out.push(field(r.depth)); continue }
      const open = r.folder && opened.has(r.path)
      const row = h("div", {
        class: `row${r.path === chosen ? " chosen" : ""}${r.path === project.current() ? " shown" : ""}`, role: "treeitem", title: r.path, "data-path": r.path, "aria-level": r.depth + 1, "aria-expanded": r.folder ? String(open) : undefined,
        "aria-selected": String(r.path === chosen), tabindex: r.path === focusable ? "0" : "-1", style: `--depth: ${r.depth}`, draggable: "true",
        onclick: () => { chosen = r.path; if (r.folder) toggle(r.path); else project.open(r.path); focus(r.path) },
        ondblclick: () => { if (!r.folder) begin("rename", r.path) },
      },
        h("span", { class: `twist${open ? " open" : ""}` }, ...(r.folder ? [icon("chevron")] : [])), mark(r.folder, r.name), h("span", { class: "label" }, r.name),
        h("span", { class: "acts" },
          ...(r.folder ? [act("newFile", `New file in ${r.name}`, () => begin("file", r.path))] : []),
          act("rename", `Rename ${r.name}`, () => begin("rename", r.path)), act("trash", `Delete ${r.name}`, () => project.remove(r.path, r.folder))))
      row.ondragstart = (e) => { e.dataTransfer!.setData("text/x-studio", r.path); e.dataTransfer!.effectAllowed = "move" }
      drop(row, r.folder ? r.path : parent(r.path))
      out.push(row)
      if (editing && editing.kind !== "rename" && editing.at === r.path) out.push(field(r.depth + 1))
    }
    list.replaceChildren(...out)
    list.scrollTop = top
  }
  const act = (name: "newFile" | "rename" | "trash", label: string, run: () => void) => tool(name, label, (e) => { e.stopPropagation(); run() }, { tabindex: "-1" })
  function drop(el: HTMLElement, folder: string) {
    el.ondragover = (e) => { if (e.dataTransfer!.types.includes("text/x-studio")) { e.preventDefault(); e.stopPropagation(); el.classList.add("over") } }
    el.ondragleave = () => el.classList.remove("over")
    el.ondrop = (e) => {
      e.preventDefault()
      e.stopPropagation()
      el.classList.remove("over")
      const from = e.dataTransfer!.getData("text/x-studio")
      const to = folder ? `${folder}/${last(from)}` : last(from)
      if (!from || to === from || folder === from || folder.startsWith(`${from}/`) || project.names().includes(to) || isFolder(to)) return
      const was = isFolder(from)
      chosen = to
      project.move(from, to, was)
      reveal(to)
    }
  }
  drop(list, "")
  const focus = (path: string) => list.querySelector<HTMLElement>(`[data-path="${CSS.escape(path)}"]`)?.focus({ preventScroll: true })
  function reveal(path: string) {
    for (let up = parent(path); up; up = parent(up)) opened.add(up)
    draw()
    list.querySelector(`[data-path="${CSS.escape(path)}"]`)?.scrollIntoView({ block: "nearest" })
  }
  list.onkeydown = (e) => {
    const all = rows(), i = all.findIndex((r) => r.path === (document.activeElement as HTMLElement)?.dataset.path)
    const r = all[i]
    if (!r) return
    const go = (path?: string) => { if (path) { chosen = path; draw(); focus(path); list.querySelector(".chosen")?.scrollIntoView({ block: "nearest" }) } }
    switch (e.key) {
      case "ArrowDown": go(all[i + 1]?.path); break
      case "ArrowUp": go(all[i - 1]?.path); break
      case "ArrowRight": if (r.folder && !opened.has(r.path)) { toggle(r.path, true); focus(r.path) } else if (r.folder) go(all[i + 1]?.path); break
      case "ArrowLeft": if (r.folder && opened.has(r.path)) { toggle(r.path, false); focus(r.path) } else go(parent(r.path)); break
      case "Enter": case " ": chosen = r.path; if (r.folder) toggle(r.path); else project.open(r.path); focus(r.path); break
      case "F2": begin("rename", r.path); break
      case "Delete": case "Backspace": project.remove(r.path, r.folder); break
      default: return
    }
    e.preventDefault()
  }
  return {
    root, draw,
    /** Another project: which folders are open, and what to call when that changes. */
    load(open: string[], save: (open: string[]) => void) { opened = new Set(open); remember = save; chosen = ""; editing = null },
    choose(path: string) { chosen = path; reveal(path) },
  }
}
