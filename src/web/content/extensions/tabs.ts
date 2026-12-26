const selectPanel = new WeakMap<Element, () => void>();
let sequence = 0;

export function revealContainers(target: Element) {
  const ancestors: Element[] = [];
  for (let node: Element | null = target; node; node = node.parentElement) {
    if (node.matches("details.ld-accordion:not([open]), .ld-tab-panel[hidden]"))
      ancestors.push(node);
  }
  for (const node of ancestors.reverse()) {
    if (node instanceof HTMLDetailsElement) node.open = true;
    else selectPanel.get(node)?.();
  }
  return ancestors.length > 0;
}

function uniqueId(group: HTMLElement) {
  let id: string;
  do {
    id = "ld-tab-" + String(++sequence);
  } while (
    group.ownerDocument.getElementById(id) ||
    (!group.isConnected && group.querySelector("#" + id))
  );
  return id;
}

function setup(group: HTMLElement) {
  const panels = Array.from(
    group.querySelectorAll<HTMLElement>(":scope > .ld-tab-panel"),
  );
  const labels = panels.map((panel) =>
    panel.querySelector<HTMLElement>(":scope > .ld-tab-label"),
  );
  if (!panels.length || labels.some((label) => !label?.textContent.trim()))
    return;
  const code = group.classList.contains("ld-code-tabs");
  const list = document.createElement("div");
  list.className = "ld-tab-list";
  list.setAttribute("role", "tablist");
  list.setAttribute("aria-label", code ? "Code examples" : "Content");
  const buttons = panels.map((panel, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.id = uniqueId(group);
    button.textContent = labels[index]?.textContent ?? "";
    button.setAttribute("role", "tab");
    button.addEventListener("click", () => {
      select(index);
    });
    button.addEventListener("keydown", (event) => {
      if (event.altKey || event.ctrlKey || event.metaKey) return;
      let next: number;
      switch (event.key) {
        case "ArrowRight":
          next = (index + 1) % panels.length;
          break;
        case "ArrowLeft":
          next = (index + panels.length - 1) % panels.length;
          break;
        case "Home":
          next = 0;
          break;
        case "End":
          next = panels.length - 1;
          break;
        default:
          return;
      }
      event.preventDefault();
      select(next);
      buttons[next]?.focus();
    });
    list.append(button);
    return button;
  });
  function select(index: number) {
    buttons.forEach((button, i) => {
      const current = i === index;
      button.tabIndex = current ? 0 : -1;
      button.setAttribute("aria-selected", String(current));
      const panel = panels[i];
      if (panel) panel.hidden = !current;
    });
  }
  const copies: HTMLButtonElement[] = [];
  buttons.forEach((button, index) => {
    const panel = panels[index];
    const label = labels[index];
    if (!panel || !label) return;
    panel.id = uniqueId(group);
    button.setAttribute("aria-controls", panel.id);
    panel.setAttribute("role", "tabpanel");
    panel.setAttribute("aria-labelledby", button.id);
    panel.tabIndex = 0;
    label.hidden = true;
    selectPanel.set(panel, () => {
      select(index);
    });
    // Viewer and static output already supply a copy control per fence.
    if (code && !panel.querySelector(".code-copy")) {
      const source = panel.querySelector("pre code");
      if (!source) return;
      const copy = document.createElement("button");
      copy.type = "button";
      copy.className = "ld-tab-copy";
      copy.textContent = "Copy";
      copy.setAttribute("aria-label", "Copy code");
      copy.addEventListener("click", () => {
        if (panel.hidden) return;
        if (typeof navigator.clipboard === "undefined") {
          copy.textContent = "Copy unavailable";
          return;
        }
        void navigator.clipboard.writeText(source.textContent).then(
          () => {
            copy.textContent = "Copied";
          },
          () => {
            copy.textContent = "Copy failed";
          },
        );
      });
      copy.addEventListener("blur", () => {
        copy.textContent = "Copy";
      });
      label.after(copy);
      copies.push(copy);
    }
  });
  group.prepend(list);
  select(0);
  return () => {
    list.remove();
    for (const copy of copies) copy.remove();
    for (const label of labels) if (label) label.hidden = false;
    for (const panel of panels) {
      selectPanel.delete(panel);
      panel.hidden = false;
      for (const attr of ["id", "role", "aria-labelledby", "tabindex"])
        panel.removeAttribute(attr);
    }
  };
}

export function initializeTabs(root: HTMLElement) {
  const cleanup = Array.from(
    root.querySelectorAll<HTMLElement>(".ld-tabs"),
    setup,
  );
  return () => {
    for (const dispose of cleanup) dispose?.();
  };
}
