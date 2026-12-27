export type MenuItem =
  | {
      kind?: "item";
      label: string;
      icon?: string;
      checked?: boolean;
      danger?: boolean;
      disabled?: boolean;
      run: () => void;
    }
  | { kind: "separator" };

export type OpenMenuOptions = {
  className?: string;
  align?: "start" | "end";
  onClose?: () => void;
};

function closeMenusWithClass(className: string): void {
  document.querySelectorAll(`.${className}`).forEach((node) => {
    node.remove();
  });
}

export function closeFloatingMenus(className = "ld-menu is-floating"): void {
  document
    .querySelectorAll(`.${className.split(" ").join(".")}`)
    .forEach((node) => {
      node.remove();
    });
}

export function positionFloatingMenu(
  menu: HTMLElement,
  anchor: HTMLElement,
  align: "start" | "end" = "end",
): void {
  const anchorRect = anchor.getBoundingClientRect();
  const margin = 8;
  menu.style.left = `${String(anchorRect.left)}px`;
  menu.style.top = `${String(anchorRect.bottom + 4)}px`;
  const menuRect = menu.getBoundingClientRect();
  let left =
    align === "end" ? anchorRect.right - menuRect.width : anchorRect.left;
  let top = anchorRect.bottom + 4;
  if (top + menuRect.height > window.innerHeight - margin) {
    top = Math.max(margin, anchorRect.top - menuRect.height - 4);
  }
  if (left + menuRect.width > window.innerWidth - margin) {
    left = Math.max(margin, window.innerWidth - menuRect.width - margin);
  }
  if (left < margin) {
    left = margin;
  }
  menu.style.left = `${String(left)}px`;
  menu.style.top = `${String(top)}px`;
}

export function openFloatingMenu(
  anchor: HTMLElement,
  items: MenuItem[],
  options: OpenMenuOptions = {},
): HTMLElement {
  const className = options.className ?? "ld-menu is-floating";
  closeMenusWithClass(className.split(" ")[0] ?? "ld-menu");
  closeFloatingMenus();

  const menu = document.createElement("div");
  menu.className = className;
  menu.setAttribute("role", "menu");

  for (const item of items) {
    if (item.kind === "separator") {
      const sep = document.createElement("div");
      sep.className = "ld-menu-separator";
      sep.setAttribute("role", "separator");
      menu.append(sep);
      continue;
    }

    const button = document.createElement("button");
    button.type = "button";
    button.className = `ld-menu-item${item.danger === true ? " is-danger" : ""}`;
    button.setAttribute(
      "role",
      item.checked === undefined ? "menuitem" : "menuitemradio",
    );
    if (item.checked !== undefined) {
      button.setAttribute("aria-checked", String(item.checked));
    }
    button.disabled = item.disabled === true;

    if (item.icon !== undefined && item.icon.length > 0) {
      const icon = document.createElement("span");
      icon.className = "ld-menu-icon";
      icon.setAttribute("aria-hidden", "true");
      icon.innerHTML = item.icon;
      button.append(icon);
    }

    const label = document.createElement("span");
    label.className = "ld-menu-label";
    label.textContent = item.label;
    button.append(label);
    if (item.checked === true) {
      const check = document.createElement("span");
      check.className = "ld-menu-check";
      check.setAttribute("aria-hidden", "true");
      check.innerHTML = MENU_ICONS.check;
      button.append(check);
    }

    button.addEventListener("mousedown", (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    button.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      dismiss();
      item.run();
    });
    menu.append(button);
  }

  document.body.append(menu);
  positionFloatingMenu(menu, anchor, options.align ?? "end");

  const dismiss = (): void => {
    menu.remove();
    window.removeEventListener("resize", dismiss);
    options.onClose?.();
  };

  window.addEventListener("resize", dismiss);
  window.setTimeout(() => {
    const onPointerDown = (event: PointerEvent): void => {
      if (
        event.target instanceof Node &&
        !menu.contains(event.target) &&
        !anchor.contains(event.target)
      ) {
        dismiss();
        window.removeEventListener("pointerdown", onPointerDown, true);
      }
    };
    window.addEventListener("pointerdown", onPointerDown, true);
  }, 0);

  return menu;
}

/** Minimal SVG icons used by floating menus. */
export const MENU_ICONS = {
  title:
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M4 7V5h16v2M12 5v14M9 19h6" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/></svg>',
  description:
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M4 6h16M4 12h12M4 18h10" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/></svg>',
  duplicate:
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><rect x="8" y="8" width="11" height="11" rx="1.5" stroke="currentColor" stroke-width="1.75"/><path d="M5 16V5.5A1.5 1.5 0 0 1 6.5 4H16" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/></svg>',
  markdown:
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M4 6h16v12H4z" stroke="currentColor" stroke-width="1.75"/><path d="M7 15V9l2.5 3L12 9v6M15 12.5 17 15l2-2.5" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  trash:
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M5 7h14M10 7V5h4v2M8 7v12h8V7" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  copy: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><rect x="9" y="9" width="10" height="10" rx="1.5" stroke="currentColor" stroke-width="1.75"/><path d="M5 15V5.5A1.5 1.5 0 0 1 6.5 4H15" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/></svg>',
  more: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><circle cx="6" cy="12" r="1.5" fill="currentColor"/><circle cx="12" cy="12" r="1.5" fill="currentColor"/><circle cx="18" cy="12" r="1.5" fill="currentColor"/></svg>',
  chevron:
    '<svg width="12" height="12" viewBox="0 0 24 24" fill="none"><path d="M6 9l6 6 6-6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  insertLeft:
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/><path d="M4 4v16" stroke="currentColor" stroke-width="1.75"/></svg>',
  insertRight:
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/><path d="M20 4v16" stroke="currentColor" stroke-width="1.75"/></svg>',
  insertAbove:
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/><path d="M4 4h16" stroke="currentColor" stroke-width="1.75"/></svg>',
  insertBelow:
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/><path d="M4 20h16" stroke="currentColor" stroke-width="1.75"/></svg>',
  moveLeft:
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M14 6l-6 6 6 6" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  moveRight:
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M10 6l6 6-6 6" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  moveUp:
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M6 14l6-6 6 6" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  moveDown:
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M6 10l6 6 6-6" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  alignLeft:
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M4 6h16M4 12h10M4 18h14" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/></svg>',
  alignCenter:
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M4 6h16M7 12h10M5 18h14" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/></svg>',
  alignRight:
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M4 6h16M10 12h10M6 18h14" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/></svg>',
  select:
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><rect x="4" y="4" width="16" height="16" rx="2" stroke="currentColor" stroke-width="1.75"/><path d="M8 12h8" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/></svg>',
  check:
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M5 12.5 10 17l9-10" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  upload:
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M12 16V5M8 9l4-4 4 4M5 19h14" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  images:
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><rect x="3" y="5" width="18" height="14" rx="2" stroke="currentColor" stroke-width="1.75"/><circle cx="9" cy="10" r="1.5" fill="currentColor"/><path d="m7 17 4-4 3 3 2-2 3 3" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  link: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M10 13a5 5 0 0 0 7.07 0l1.41-1.41a5 5 0 0 0-7.07-7.07L10 5.93" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/><path d="M14 11a5 5 0 0 0-7.07 0L5.52 12.4a5 5 0 0 0 7.07 7.07L14 18.07" stroke="currentColor" stroke-width="1.75" stroke-linecap="round"/></svg>',
  resize:
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M14 4h6v6M10 20H4v-6M20 4 13 11M4 20l7-7" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  alt: '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M4 18V6h6a4 4 0 0 1 0 8H4M14 18l3-12h1l3 12M15.2 14h4.6" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/></svg>',
  reset:
    '<svg width="16" height="16" viewBox="0 0 24 24" fill="none"><path d="M4 12a8 8 0 1 0 2.3-5.7M4 4v5h5" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"/></svg>',
} as const;
