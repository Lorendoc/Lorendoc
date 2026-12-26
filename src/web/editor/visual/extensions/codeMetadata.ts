import { isolateHistory } from "@codemirror/commands";
import type { EditorView } from "@codemirror/view";
import {
  highlightRanges,
  type Fence,
} from "../../../../shared/markdown/extensions/index.js";
import { fenceAt } from "./blocks";

export type CodeSettings = {
  title: string;
  lineNumbers: boolean;
  start: number;
  highlight: string;
  wrap: boolean;
};

export function settingsOf(fence: Fence): CodeSettings {
  return {
    title: fence.title ?? "",
    lineNumbers: fence.lineNumbers,
    start: fence.start,
    highlight: fence.highlight,
    wrap: fence.wrap,
  };
}

function quote(text: string) {
  return '"' + text.replace(/["\\]/gu, "\\$&") + '"';
}

// Patch just the changed tokens. Preserve unknown metadata, tab names, whitespace,
// fence length and the spelling of untouched values.
export function updateCodeSettings(
  view: EditorView,
  fence: Fence,
  next: CodeSettings,
) {
  if (fenceAt(view.state.doc, fence.opening.from) !== fence) return false;
  const old = settingsOf(fence);
  const replacements = new Map<string, string>();
  if (next.title !== old.title)
    replacements.set("title", next.title ? "title=" + quote(next.title) : "");
  if (next.highlight !== old.highlight)
    replacements.set(
      "highlight",
      next.highlight ? "highlight=" + quote(next.highlight) : "",
    );
  if (next.wrap !== old.wrap) replacements.set("wrap", next.wrap ? "wrap" : "");
  if (next.lineNumbers !== old.lineNumbers || next.start !== old.start) {
    replacements.set("lineNumbers", next.lineNumbers ? "lineNumbers" : "");
    replacements.set(
      "start",
      next.lineNumbers && next.start !== 1 ? "start=" + String(next.start) : "",
    );
  }
  if (!replacements.size) return false;
  const { doc } = view.state;
  const changes: { from: number; to: number; insert: string }[] = [];
  const seen = new Set<string>();
  for (const attr of fence.attributes) {
    const value = replacements.get(attr.key);
    if (value === undefined) continue;
    const insert = seen.has(attr.key) ? "" : value;
    seen.add(attr.key);
    const from =
      !insert && doc.sliceString(attr.from - 1, attr.from) === " "
        ? attr.from - 1
        : attr.from;
    changes.push({ from, to: attr.to, insert });
  }
  const added = Array.from(replacements)
    .filter(([key, value]) => !seen.has(key) && value)
    .map(([, value]) => value);
  if (added.length) {
    const end = fence.opening.to;
    const lang = fence.node.lang ? "" : "plaintext";
    changes.push({ from: end, to: end, insert: lang + " " + added.join(" ") });
  }
  view.dispatch({
    changes,
    annotations: isolateHistory.of("full"),
    userEvent: "input",
  });
  return true;
}

export function openCodeSettings(
  view: EditorView,
  from: number,
  marked: boolean,
) {
  const fence = fenceAt(view.state.doc, from);
  if (!fence) return;
  const dialog = document.createElement("dialog");
  dialog.className = "ld-code-settings";
  dialog.setAttribute("aria-label", "Code settings");
  const form = document.createElement("form");
  const heading = document.createElement("h3");
  heading.textContent = "Code settings";
  form.append(heading);
  function field(label: string, type: string, value: string | boolean) {
    const row = document.createElement("label");
    const input = document.createElement("input");
    input.type = type;
    input.setAttribute("aria-label", label);
    if (typeof value === "string") input.value = value;
    else input.checked = value;
    if (type === "checkbox") row.append(input, label);
    else row.append(label, input);
    form.append(row);
    return input;
  }
  const current = settingsOf(fence);
  const title = field("Title", "text", current.title);
  title.placeholder = "Optional file name or title";
  if (marked) {
    const note = document.createElement("small");
    note.textContent =
      "The Markdown title (%% title) takes priority. Edit it above the code block.";
    form.append(note);
  }
  const numbers = field("Line numbers", "checkbox", current.lineNumbers);
  const start = field("Start at", "number", String(current.start));
  start.min = "1";
  start.max = String(Number.MAX_SAFE_INTEGER - fence.lines + 1);
  start.step = "1";
  start.required = true;
  start.disabled = !numbers.checked;
  numbers.onchange = () => {
    start.disabled = !numbers.checked;
  };
  const highlight = field("Highlight lines", "text", current.highlight);
  highlight.placeholder = "1,3-5";
  const hint = document.createElement("small");
  hint.textContent =
    "Use source lines 1–" +
    String(fence.lines) +
    ", regardless of the starting number.";
  form.append(hint);
  const wrap = field("Wrap long lines", "checkbox", current.wrap);
  const actions = document.createElement("div");
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.textContent = "Cancel";
  cancel.onclick = () => {
    dialog.close();
  };
  const apply = document.createElement("button");
  apply.type = "submit";
  apply.textContent = "Apply";
  actions.append(cancel, apply);
  form.append(actions);
  dialog.append(form);
  document.body.append(dialog);
  dialog.onclose = () => {
    dialog.remove();
    view.focus();
  };
  title.oninput = () => {
    title.setCustomValidity("");
  };
  highlight.oninput = () => {
    highlight.setCustomValidity("");
  };
  form.onsubmit = (event) => {
    event.preventDefault();
    const ranges =
      highlight.value === current.highlight
        ? current.highlight
        : highlight.value.trim();
    if (ranges && ranges !== current.highlight)
      highlightRanges(ranges, fence.lines, () => {
        highlight.setCustomValidity(
          "Use valid source lines, for example 1,3-4.",
        );
      });
    if (
      title.value.includes("`") &&
      view.state.doc.sliceString(from, from + 1) === "`"
    )
      title.setCustomValidity(
        "Backtick fences cannot contain a backtick in the title.",
      );
    if (!form.reportValidity()) return;
    updateCodeSettings(view, fence, {
      title: title.value === current.title ? current.title : title.value.trim(),
      lineNumbers: numbers.checked,
      start: numbers.checked ? start.valueAsNumber : 1,
      highlight: ranges,
      wrap: wrap.checked,
    });
    dialog.close();
  };
  dialog.showModal();
}
