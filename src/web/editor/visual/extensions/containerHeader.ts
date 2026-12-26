import { WidgetType, type EditorView } from "@codemirror/view";
import type {
  Container,
  Fence,
} from "../../../../shared/markdown/extensions/index.js";
import { openFloatingMenu, type MenuItem } from "../../ui/menu";
import { blockAction, blocks, replaceBlock, fenceAt } from "./blocks";
import {
  changeItems,
  choose,
  editSettings,
  insertContainer,
  items,
  type Operation,
} from "./groups";

const names = {
  tabs: "Content tabs",
  "code-tabs": "Code tabs",
  card: "Card",
  cards: "Card group",
  accordion: "Accordion",
} as const;
export function insertDiagram(view: EditorView) {
  const { doc, selection } = view.state;
  const head = selection.main.head;
  const outer = blocks(doc).find(
    (n) => n.opening.from <= head && head <= n.closing.to,
  );
  const from = outer?.closing.to ?? doc.lineAt(head).to;
  const prefix = from ? "\n\n" : "";
  const insert =
    prefix + "```mermaid\nflowchart LR\n    A[Start] --> B[End]\n```\n";
  const candidate = view.state.changes({ from, insert }).apply(doc);
  if (!fenceAt(candidate, from + prefix.length)?.diagram) return;
  replaceBlock(view, { from, to: from }, insert, from + insert.length);
}
export function containerMenu(view: EditorView, anchor: HTMLElement) {
  openFloatingMenu(
    anchor,
    [
      ...(Object.keys(names) as (keyof typeof names)[]).map((name) => ({
        label: names[name],
        run: () => {
          insertContainer(view, name);
        },
      })),
      {
        label: "Mermaid diagram",
        run: () => {
          insertDiagram(view);
        },
      },
    ],
    { align: "start" },
  );
}
function settings(view: EditorView, node: Container | Fence, title: string) {
  const dialog = document.createElement("dialog");
  dialog.className = "ld-code-settings";
  const form = document.createElement("form");
  const heading = document.createElement("h3");
  const card = "name" in node && node.name === "card";
  const accordion = "name" in node && node.name === "accordion";
  heading.textContent = card
    ? "Card settings"
    : accordion
      ? "Accordion settings"
      : "Rename tab";
  dialog.setAttribute("aria-label", heading.textContent);
  form.append(heading);
  function field(name: string, value: string) {
    const row = document.createElement("label");
    const input = document.createElement("input");
    input.value = value;
    input.setAttribute("aria-label", name);
    row.append(name, input);
    form.append(row);
    return input;
  }
  const label = field(card || accordion ? "Title" : "Tab name", title);
  label.required = true;
  label.pattern = ".*\\S.*";
  const href = card ? field("Link", String(node.settings.href ?? "")) : null;
  const icon = card ? field("Icon", String(node.settings.icon ?? "")) : null;
  if (icon) icon.placeholder = "book, rocket, code, settings, github, cloud";
  const open = accordion ? field("Open by default", "") : null;
  if (open && accordion) {
    open.type = "checkbox";
    open.checked = !!node.settings.open;
  }
  const actions = document.createElement("div");
  const cancel = document.createElement("button");
  cancel.type = "button";
  cancel.textContent = "Cancel";
  cancel.onclick = () => {
    dialog.close();
  };
  const apply = document.createElement("button");
  apply.textContent = "Apply";
  apply.type = "submit";
  actions.append(cancel, apply);
  form.append(actions);
  dialog.append(form);
  document.body.append(dialog);
  dialog.onclose = () => {
    dialog.remove();
    view.focus();
  };
  form.oninput = () => {
    label.setCustomValidity("");
  };
  form.onsubmit = (event) => {
    event.preventDefault();
    if (
      editSettings(view, node, {
        ...(label.value !== title ? { label: label.value } : {}),
        ...(href && icon ? { href: href.value, icon: icon.value } : {}),
        ...(open ? { open: open.checked } : {}),
      })
    )
      dialog.close();
    else {
      label.setCustomValidity("Cannot apply this value to the Markdown block.");
      label.reportValidity();
    }
  };
  dialog.showModal();
  label.select();
}

export class ContainerHeader extends WidgetType {
  constructor(
    readonly node: Container,
    readonly selected: number,
    readonly parent?: Container,
  ) {
    super();
  }
  override eq(other: ContainerHeader) {
    return (
      this.node === other.node &&
      this.selected === other.selected &&
      this.parent === other.parent
    );
  }
  toDOM(view: EditorView) {
    const { node, selected, parent } = this;
    const group = parent ?? node;
    const tabs = node.name === "tabs" || node.name === "code-tabs";
    const list =
      tabs || group.name === "cards" ? items(view.state.doc, group) : [];
    const index = parent ? list.findIndex((i) => i.node === node) : selected;
    const current = list[index];
    const root = document.createElement("span");
    root.contentEditable = "false";
    root.className = "cm-container-header";
    function button(text: string, label: string, run: () => void) {
      const el = document.createElement("button");
      el.type = "button";
      el.textContent = text;
      el.setAttribute("aria-label", label);
      el.title = label;
      el.onclick = run;
      root.append(el);
      return el;
    }
    const name = names[node.name as keyof typeof names];
    const menu: MenuItem[] = [];
    function action(label: string, op: Operation, disabled = false): MenuItem {
      return {
        label,
        disabled,
        danger: op === "delete",
        run: () => {
          changeItems(view, group, index, op);
        },
      };
    }
    if (tabs) {
      const strip = document.createElement("span");
      strip.className = "cm-container-tabs";
      strip.dataset.from = String(node.opening.from);
      strip.setAttribute("role", "group");
      strip.setAttribute("aria-label", name);
      root.append(strip);
      list.forEach((item, i) => {
        const tab = button(item.label, item.label, () => {
          choose(view, node, i);
        });
        tab.setAttribute("aria-pressed", String(i === index));
        tab.onkeydown = (event) => {
          if (!["ArrowLeft", "ArrowRight", "Home", "End"].includes(event.key))
            return;
          event.preventDefault();
          const next =
            event.key === "Home"
              ? 0
              : event.key === "End"
                ? list.length - 1
                : (i + (event.key === "ArrowRight" ? 1 : -1) + list.length) %
                  list.length;
          choose(view, node, next);
          const buttons = view.dom.querySelectorAll<HTMLButtonElement>(
            '.cm-container-tabs[data-from="' +
              String(node.opening.from) +
              '"] button',
          );
          buttons[next]?.focus();
        };
        strip.append(tab);
      });
      if (current)
        menu.push({
          label: "Rename tab",
          run: () => {
            settings(view, current.node, current.label);
          },
        });
      if (current && current.node.body.from === current.node.body.to)
        menu.push({
          label: "Add body",
          run: () => {
            replaceBlock(view, current.node.body, "\n");
          },
        });
    } else if (node.name === "cards") {
      const label = document.createElement("strong");
      label.textContent = "Cards";
      root.append(label);
      const select = document.createElement("select");
      select.setAttribute("aria-label", "Card columns");
      for (let i = 1; i <= 4; i++) {
        const option = document.createElement("option");
        option.value = String(i);
        option.textContent = String(i) + (i === 1 ? " column" : " columns");
        select.append(option);
      }
      select.value = String(node.settings.columns);
      select.onchange = () => {
        editSettings(view, node, { columns: Number(select.value) });
      };
      root.append(select);
    } else {
      const edit = () => {
        settings(view, node, node.label ?? "");
      };
      const label = button(
        node.label ?? name,
        "Edit " + name.toLowerCase(),
        edit,
      );
      label.className = "cm-container-title";
      const hint = document.createElement("small");
      hint.textContent =
        node.name === "accordion"
          ? node.settings.open
            ? "Initially open"
            : "Initially closed"
          : [node.settings.icon, node.settings.href]
              .filter(Boolean)
              .join(" · ");
      root.append(hint);
      menu.push({ label: name + " settings", run: edit });
      if (node.body.from === node.body.to)
        menu.push({
          label: "Add body",
          run: () => {
            replaceBlock(view, node.body, "\n");
          },
        });
    }
    if (tabs || node.name === "cards")
      button("+", tabs ? "Add tab" : "Add card", () => {
        changeItems(view, group, tabs ? index : list.length - 1, "add");
      });
    if (tabs || parent) {
      const kind = tabs ? "tab" : "card";
      menu.push(
        action(tabs ? "Move left" : "Move up", "previous", index === 0),
        action(
          tabs ? "Move right" : "Move down",
          "next",
          index === list.length - 1,
        ),
        action("Duplicate " + kind, "duplicate"),
        action("Delete " + kind, "delete", list.length === 1),
        { kind: "separator" },
      );
    }
    const run = (action: "duplicate" | "delete" | "source") => () => {
      if (blocks(view.state.doc).includes(node))
        blockAction(view, node, action);
    };
    menu.push({ label: "Edit Markdown", run: run("source") });
    if (!parent)
      menu.push(
        { label: "Duplicate " + name.toLowerCase(), run: run("duplicate") },
        {
          label: "Delete " + name.toLowerCase(),
          danger: true,
          run: run("delete"),
        },
      );
    const more = button("⋯", name + " options", () => {
      openFloatingMenu(more, menu);
    });
    more.setAttribute("aria-haspopup", "menu");
    return root;
  }
}
