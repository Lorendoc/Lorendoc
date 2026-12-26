import type { EditorView } from "@codemirror/view";
import { isolateHistory } from "@codemirror/commands";
import { fenceAt } from "./blocks";
import { mountDiagram } from "../../../content/extensions/diagrams";

export function editDiagram(view: EditorView, from: number) {
  const doc = view.state.doc;
  const fence = fenceAt(doc, from);
  if (!fence?.diagram || !fence.closing) return;
  const dialog = document.createElement("dialog");
  dialog.className = "ld-code-settings ld-diagram-editor";
  dialog.setAttribute("aria-label", "Edit diagram");
  const form = document.createElement("form");
  const heading = document.createElement("h3");
  heading.textContent = "Edit Mermaid diagram";
  const source = document.createElement("textarea");
  source.setAttribute("aria-label", "Mermaid source");
  source.spellcheck = false;
  source.value = fence.node.value;
  const preview = document.createElement("section");
  const placeholder = document.createElement("span");
  preview.append(placeholder);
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
  form.append(heading, source, preview, actions);
  dialog.append(form);
  document.body.append(dialog);
  let dispose: (() => void) | undefined;
  let timer: number | undefined;
  function refresh() {
    dispose = mountDiagram(placeholder, source.value, placeholder);
  }
  source.oninput = () => {
    source.setCustomValidity("");
    dispose?.();
    window.clearTimeout(timer);
    timer = window.setTimeout(refresh, 350);
  };
  form.onsubmit = (event) => {
    event.preventDefault();
    if (source.value !== fence.node.value) {
      const insert = source.value + "\n";
      if (view.state.doc !== doc) {
        source.setCustomValidity(
          "The document changed. Reopen this diagram to edit it.",
        );
        source.reportValidity();
        return;
      }
      const changes = view.state.changes({ ...fence.body, insert });
      const candidate = fenceAt(changes.apply(doc), from);
      if (!candidate?.diagram || candidate.node.value !== source.value) {
        source.setCustomValidity(
          "Cannot replace this fence safely. Use Edit Markdown to change the markers.",
        );
        source.reportValidity();
        return;
      }
      view.dispatch({ changes, annotations: isolateHistory.of("full") });
    }
    dialog.close();
  };
  dialog.onclose = () => {
    window.clearTimeout(timer);
    dispose?.();
    dialog.remove();
  };
  dialog.showModal();
  refresh();
  source.focus();
}
