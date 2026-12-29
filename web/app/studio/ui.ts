// The small pieces of the studio's interface: elements, icons, a menu, edges to drag, a question.

type Props = Record<string, unknown> | null
/** `h("button", { class: "run", onclick }, "Run")` */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, props?: Props, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag)
  for (const [k, v] of Object.entries(props ?? {})) {
    if (k.startsWith("on")) (el as any)[k] = v
    else if (k.startsWith("aria-") && v !== undefined) el.setAttribute(k, String(v))
    else if (v === true) el.setAttribute(k, "")
    else if (v !== false && v !== undefined) el.setAttribute(k, String(v))
  }
  el.append(...children)
  return el
}

const PATHS = {
  chevron: "M6 4l4 4-4 4", down: "M4 6l4 4 4-4", up: "M4 10l4-4 4 4", check: "M3 8.5l3 3 7-7",
  newFile: "M9 2H4v12h4M9 2l3 3v2M9 2v3h3M12 9.5v5M9.5 12h5", newFolder: "M8 13H2V3h4l1.5 2H14v3M12 9.5v5M9.5 12h5",
  collapse: "M5 3h8v8M3 5h8v8H3zM5 9h4", rename: "M10.5 3l2.5 2.5L6 12.5l-3 .5.5-3zM9 4.5L11.5 7", trash: "M3 4.5h10M6 4.5V3h4v1.5M4.5 4.5l.5 9h6l.5-9M7 7v4M9 7v4",
  rotate: "M2.5 5.5h5v8h-5zM9.5 13.5h4v-5h-4M9.5 2.5a4 4 0 0 1 4 3.5M11.8 4.8l1.7 1.6 1.3-1.9", reload: "M12.5 6A5 5 0 1 0 13 9M13 3v3h-3", plus: "M8 3v10M3 8h10", minus: "M3 8h10",
  fit: "M3 6V3h3M10 3h3v3M13 10v3h-3M6 13H3v-3", panel: "M2 3h12v10H2zM2 9.5h12", clear: "M4 4l8 8M12 4l-8 8", back: "M9.5 4l-4 4 4 4",
  box: "M8 1.8l5.5 3v6.4L8 14.2l-5.5-3V4.8zM2.5 4.8L8 7.8l5.5-3M8 7.8v6.4",
  download: "M8 2.5v7.5M4.8 7L8 10.2 11.2 7M3 13.2h10", close: "M4 4l8 8M12 4l-8 8",
  qr: "M2.5 2.5h4v4h-4zM9.5 2.5h4v4h-4zM2.5 9.5h4v4h-4zM9.5 9.5h1.5v1.5M13.5 9.5v1.5M9.5 13.5h1.5M13.5 13v.5",
  send: "M4.5 2h7v12h-7zM8 9.5V5.5M6.2 7L8 5.2 9.8 7",
  files: "M5 2h5l3 3v7H5zM3 5v9h7", code: "M5.5 4.5L2 8l3.5 3.5M10.5 4.5L14 8l-3.5 3.5", phone: "M4.5 2h7v12h-7zM7 12h2", console: "M2 3h12v10H2zM4.5 6l2 2-2 2M8.5 10h3",
}
export type Icon = keyof typeof PATHS
export function icon(name: Icon): Node {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg")
  svg.setAttribute("viewBox", "0 0 16 16")
  svg.setAttribute("aria-hidden", "true")
  svg.setAttribute("class", "ico")
  const path = document.createElementNS("http://www.w3.org/2000/svg", "path")
  path.setAttribute("d", PATHS[name])
  svg.append(path)
  return svg
}
export const tool = (name: Icon, label: string, onclick: (e: MouseEvent) => void, more: Record<string, unknown> = {}) =>
  h("button", { type: "button", class: "tool", title: label, "aria-label": label, onclick, ...more }, icon(name))

export interface Choice { value: string; title: string; note?: string; group: string }
/** A list to choose from: arrows, Enter, Escape and the first letters work, as in the browser's own. */
export function menu(label: string, choices: Choice[], chosen: (value: string) => void) {
  let value = choices[0].value, at = 0, typed = "", forget = 0
  const text = h("span")
  const list = h("div", { class: "options", role: "listbox", id: "studio-projects", "aria-label": label, tabindex: "-1", hidden: true })
  const button = h("button", { type: "button", class: "pick", role: "combobox", "aria-haspopup": "listbox", "aria-expanded": "false", "aria-controls": list.id, "aria-label": label }, text, icon("down"))
  const root = h("div", { class: "menu" }, button, list)
  const rows = choices.map((c, i) => h("div", { class: "option", role: "option", id: `studio-project-${c.value}`, "data-value": c.value, onpointermove: () => point(i), onclick: () => take(i) },
    icon("check"), h("span", null, h("b", null, c.title), ...(c.note ? [h("small", null, c.note)] : []))))
  let group = ""
  choices.forEach((c, i) => {
    if (c.group !== group) list.append(h("div", { class: "group", role: "presentation" }, (group = c.group)))
    list.append(rows[i])
  })
  function point(i: number) {
    at = (i + rows.length) % rows.length
    rows.forEach((r, n) => r.classList.toggle("at", n === at))
    button.setAttribute("aria-activedescendant", rows[at].id)
  }
  function toggle(on: boolean) {
    if (on === !list.hidden) return
    list.hidden = !on
    button.setAttribute("aria-expanded", String(on))
    if (!on) return button.removeAttribute("aria-activedescendant")
    point(choices.findIndex((c) => c.value === value))
    rows[at].scrollIntoView({ block: "nearest" })
  }
  function take(i: number) {
    toggle(false)
    button.focus()
    if (choices[i].value !== value) chosen(choices[i].value)
  }
  button.onclick = () => toggle(list.hidden)
  root.addEventListener("focusout", (e) => { if (!root.contains(e.relatedTarget as Node)) toggle(false) })
  button.onkeydown = (e) => {
    const open = !list.hidden
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); open ? point(at + (e.key === "ArrowDown" ? 1 : -1)) : toggle(true) }
    else if (open && (e.key === "Home" || e.key === "End")) { e.preventDefault(); point(e.key === "Home" ? 0 : rows.length - 1) }
    else if (open && (e.key === "Enter" || e.key === " ")) { e.preventDefault(); take(at) }
    else if (open && e.key === "Escape") { e.preventDefault(); toggle(false) }
    else if (e.key.length === 1 && e.key !== " " && !e.ctrlKey && !e.metaKey) {
      clearTimeout(forget)
      typed += e.key.toLowerCase()
      forget = window.setTimeout(() => { typed = "" }, 700)
      toggle(true)
      const found = choices.findIndex((c) => c.title.toLowerCase().startsWith(typed))
      if (found >= 0) point(found)
    }
  }
  return {
    root,
    set(next: string) {
      value = next
      text.textContent = choices.find((c) => c.value === next)?.title ?? next
      rows.forEach((r, i) => r.setAttribute("aria-selected", String(choices[i].value === next)))
    },
  }
}

/** An edge between two panes. `size` is given in pixels, or `null` for the size it had at first. */
export function edge(label: string, across: boolean, at: (e: PointerEvent) => number, now: () => number, set: (size: number | null) => void) {
  const el = h("div", { class: `edge ${across ? "across" : "along"}`, role: "separator", "aria-label": label, "aria-orientation": across ? "vertical" : "horizontal", tabindex: "0", title: "Drag to resize, double-click to reset" })
  el.onpointerdown = (e) => {
    if (e.button) return
    e.preventDefault()
    el.setPointerCapture(e.pointerId)
    // the app is in a frame, which would keep the pointer for itself
    document.documentElement.classList.add("dragging", across ? "ew" : "ns")
    el.onpointermove = (m) => set(at(m))
    el.onpointerup = el.onpointercancel = () => {
      el.onpointermove = null
      document.documentElement.classList.remove("dragging", "ew", "ns")
    }
  }
  el.ondblclick = () => set(null)
  // the pane that is measured is before the edge for the files, after it for the others
  const grows = label === "Files" ? "ArrowRight" : across ? "ArrowLeft" : "ArrowUp"
  const shrinks = label === "Files" ? "ArrowLeft" : across ? "ArrowRight" : "ArrowDown"
  el.onkeydown = (e) => {
    if (e.key !== grows && e.key !== shrinks) return
    e.preventDefault()
    set(now() + (e.key === grows ? 24 : -24))
  }
  return el
}

/** A question before something is lost. */
export function sure(title: string, text: string, yes: string): Promise<boolean> {
  return new Promise((resolve) => {
    const ask = h("dialog", { class: "sure", "aria-label": title },
      h("form", { method: "dialog" }, h("strong", null, title), h("p", null, text), h("div", null, h("button", { value: "no" }, "Cancel"), h("button", { value: "yes", class: "first" }, yes))))
    ask.onclose = () => { resolve(ask.returnValue === "yes"); ask.remove() }
    document.querySelector(".studio")!.append(ask)
    ask.showModal()
    ask.querySelector<HTMLElement>(".first")!.focus()
  })
}
