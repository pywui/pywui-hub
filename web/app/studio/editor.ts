import { css } from "@codemirror/lang-css"
import { html } from "@codemirror/lang-html"
import { javascript } from "@codemirror/lang-javascript"
import { json } from "@codemirror/lang-json"
import { markdown } from "@codemirror/lang-markdown"
import { python } from "@codemirror/lang-python"
import { HighlightStyle, indentUnit, StreamLanguage, syntaxHighlighting } from "@codemirror/language"
import { toml } from "@codemirror/legacy-modes/mode/toml"
import { indentWithTab } from "@codemirror/commands"
import { EditorState, type Extension } from "@codemirror/state"
import { tags as t } from "@lezer/highlight"
import { basicSetup } from "codemirror"
import { EditorView, keymap } from "@codemirror/view"

// the colours of the site's code, in style.css: they follow its white and dark
const colours = HighlightStyle.define([
  { tag: [t.keyword, t.operatorKeyword, t.modifier, t.controlKeyword], color: "var(--k)" },
  { tag: [t.string, t.regexp, t.special(t.string)], color: "var(--s)" },
  { tag: [t.number, t.bool, t.null, t.atom], color: "var(--n)" },
  { tag: [t.typeName, t.className, t.tagName, t.namespace], color: "var(--t)" },
  { tag: [t.function(t.variableName), t.function(t.propertyName), t.meta, t.heading], color: "var(--f)" },
  { tag: [t.propertyName, t.attributeName], color: "var(--n)" },
  { tag: t.comment, color: "var(--c)" },
])

const look = EditorView.theme({
  "&": { height: "100%", fontSize: "13px", backgroundColor: "var(--page)", color: "var(--ink)" },
  ".cm-scroller": { fontFamily: "var(--font-geist-mono)", lineHeight: "1.6" },
  ".cm-gutters": { backgroundColor: "var(--page)", color: "var(--soft)", border: "0" },
  ".cm-activeLine, .cm-activeLineGutter": { backgroundColor: "color-mix(in srgb, var(--wash) 70%, transparent)" },
  ".cm-cursor": { borderLeftColor: "var(--ink)" },
  "&.cm-focused .cm-selectionBackground, .cm-selectionBackground, ::selection": { backgroundColor: "color-mix(in srgb, var(--blue) 26%, transparent) !important" },
  "&.cm-focused": { outline: "none" },
  ".cm-panels, .cm-tooltip": { backgroundColor: "var(--wash)", color: "var(--ink)", borderColor: "var(--line)" },
  ".cm-tooltip-autocomplete ul li[aria-selected]": { backgroundColor: "var(--button)", color: "#fff" },
})

function language(name: string): Extension {
  switch (name.split(".").pop()) {
    case "py": return [python(), indentUnit.of("    ")]
    case "ts": return javascript({ typescript: true })
    case "tsx": return javascript({ typescript: true, jsx: true })
    case "js": case "jsx": return javascript({ jsx: true })
    case "css": return css()
    case "html": case "svg": return html()
    case "json": return json()
    case "md": return markdown()
    case "toml": return StreamLanguage.define(toml)
  }
  return []
}

export function editor(parent: HTMLElement, changed: (text: string) => void) {
  const view = new EditorView({ parent })
  const states = new Map<string, EditorState>()
  let current = ""
  const fresh = (name: string, text: string) => EditorState.create({
    doc: text,
    extensions: [
      basicSetup, keymap.of([indentWithTab]), language(name), look, syntaxHighlighting(colours),
      EditorView.contentAttributes.of({ "aria-label": name }),
      EditorView.updateListener.of((u) => { if (u.docChanged) changed(u.state.doc.toString()) }),
    ],
  })
  return {
    /** Each file keeps its place and what can be undone. */
    open(name: string, text: string, line?: number, column = 1) {
      if (current) states.set(current, view.state)
      current = name
      const kept = states.get(name)
      view.setState(kept && kept.doc.toString() === text ? kept : fresh(name, text))
      if (line) {
        const at = view.state.doc.line(Math.min(line, view.state.doc.lines))
        view.dispatch({ selection: { anchor: Math.min(at.from + column - 1, at.to) }, effects: EditorView.scrollIntoView(at.from, { y: "center" }) })
        view.focus()
      }
    },
    forget() { states.clear(); current = "" },
    destroy() { view.destroy() },
  }
}
