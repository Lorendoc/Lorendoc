import { WidgetType, EditorView } from "@codemirror/view";

import { listCodeLanguageOptions } from "../codeLanguageOptions";
import {
  MENU_ICONS,
  closeFloatingMenus,
  openFloatingMenu,
  type MenuItem,
} from "../ui/menu";
import {
  parseLorendocImageAlt,
  serializeLorendocImageAlt,
} from "../visual/imageSize";
import {
  addDescription,
  addTitle as addTitleOp,
  codeBlockBodyText,
  deleteCodeBlock,
  duplicateCodeBlock,
  removeDescription,
  removeTitle,
} from "./codeBlockOps";
import { requestCodeSourceEffect } from "./codeBlockSource";

export class BulletWidget extends WidgetType {
  override eq(): boolean {
    return true;
  }

  override toDOM(): HTMLElement {
    const span = document.createElement("span");
    span.className = "cm-md-bullet";
    span.textContent = "•";
    span.setAttribute("aria-hidden", "true");
    return span;
  }

  override ignoreEvent(): boolean {
    return true;
  }
}

export class OrderedMarkerWidget extends WidgetType {
  constructor(readonly label: string) {
    super();
  }

  override eq(other: OrderedMarkerWidget): boolean {
    return other.label === this.label;
  }

  override toDOM(): HTMLElement {
    const span = document.createElement("span");
    span.className = "cm-md-ordered";
    span.textContent = this.label;
    span.setAttribute("aria-hidden", "true");
    return span;
  }

  override ignoreEvent(): boolean {
    return true;
  }
}

export class TaskCheckboxWidget extends WidgetType {
  constructor(
    readonly checked: boolean,
    readonly lineFrom: number,
  ) {
    super();
  }

  override eq(other: TaskCheckboxWidget): boolean {
    return other.checked === this.checked && other.lineFrom === this.lineFrom;
  }

  override toDOM(view: EditorView): HTMLElement {
    const input = document.createElement("input");
    input.type = "checkbox";
    input.className = "cm-md-task";
    input.checked = this.checked;
    input.setAttribute("aria-label", "Toggle task");
    input.addEventListener("mousedown", (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    input.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      const line = view.state.doc.lineAt(this.lineFrom);
      const unchecked = /^(\s*[-*+]\s+)\[ \](\s)/u.exec(line.text);
      const checked = /^(\s*[-*+]\s+)\[x\](\s)/iu.exec(line.text);
      if (unchecked !== null) {
        const start = line.from + (unchecked[1]?.length ?? 0);
        view.dispatch({
          changes: { from: start, to: start + 3, insert: "[x]" },
        });
        return;
      }
      if (checked !== null) {
        const start = line.from + (checked[1]?.length ?? 0);
        view.dispatch({
          changes: { from: start, to: start + 3, insert: "[ ]" },
        });
      }
    });
    return input;
  }

  override ignoreEvent(): boolean {
    return false;
  }
}

export class HardBreakWidget extends WidgetType {
  override eq(): boolean {
    return true;
  }

  override toDOM(): HTMLElement {
    const span = document.createElement("span");
    span.className = "cm-md-hardbreak";
    span.append(document.createElement("br"));
    span.setAttribute("aria-hidden", "true");
    return span;
  }

  override ignoreEvent(): boolean {
    return true;
  }
}

export class HorizontalRuleWidget extends WidgetType {
  override eq(): boolean {
    return true;
  }

  override toDOM(): HTMLElement {
    const hr = document.createElement("hr");
    hr.className = "cm-md-hr";
    return hr;
  }

  override ignoreEvent(): boolean {
    return true;
  }
}

function iconButton(
  className: string,
  label: string,
  svg: string,
  onClick: () => void,
): HTMLButtonElement {
  const button = document.createElement("button");
  button.type = "button";
  button.className = className;
  button.title = label;
  button.setAttribute("aria-label", label);
  button.innerHTML = svg;
  button.addEventListener("mousedown", (event) => {
    event.preventDefault();
    event.stopPropagation();
  });
  button.addEventListener("click", (event) => {
    event.preventDefault();
    event.stopPropagation();
    onClick();
  });
  return button;
}

export class ImageWidget extends WidgetType {
  constructor(
    readonly alt: string,
    readonly src: string,
    readonly displaySrc: string,
    readonly from: number,
    readonly to: number,
    readonly width: number | null,
    readonly height: number | null,
  ) {
    super();
  }

  override eq(other: ImageWidget): boolean {
    return (
      other.alt === this.alt &&
      other.src === this.src &&
      other.displaySrc === this.displaySrc &&
      other.from === this.from &&
      other.to === this.to &&
      other.width === this.width &&
      other.height === this.height
    );
  }

  override toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement("span");
    wrap.className = "cm-md-image";
    wrap.contentEditable = "false";
    wrap.tabIndex = 0;

    const img = document.createElement("img");
    img.src = this.displaySrc;
    img.alt = this.alt;
    if (this.width !== null) {
      img.width = this.width;
    }
    if (this.height !== null) {
      img.height = this.height;
    }
    img.draggable = false;
    img.addEventListener("error", () => {
      wrap.classList.add("is-broken");
      if (!wrap.querySelector(".cm-md-image-fallback")) {
        const fallback = document.createElement("span");
        fallback.className = "cm-md-image-fallback";
        fallback.textContent =
          this.alt.length > 0 ? this.alt : "Image unavailable";
        wrap.append(fallback);
      }
    });

    const overlay = document.createElement("div");
    overlay.className = "cm-md-image-overlay";

    let naturalWidth = this.width ?? 0;
    let keepAspect = true;
    let popover: HTMLElement | null = null;
    let sizeBadge: HTMLElement | null = null;

    const applyAlt = (nextWidth: number | null, nextAlt = this.alt): void => {
      const nextSerialized = serializeLorendocImageAlt({
        alt: nextAlt,
        width: nextWidth,
        height: null,
      });
      const insert = `![${nextSerialized}](${this.src})`;
      view.dispatch({
        changes: { from: this.from, to: this.to, insert },
      });
    };

    const closePopover = (): void => {
      popover?.remove();
      popover = null;
    };

    const showSizeBadge = (width: number): void => {
      if (sizeBadge === null) {
        sizeBadge = document.createElement("span");
        sizeBadge.className = "cm-md-image-size-badge";
        wrap.append(sizeBadge);
      }
      sizeBadge.textContent = `${String(width)}px`;
    };

    const hideSizeBadge = (): void => {
      sizeBadge?.remove();
      sizeBadge = null;
    };

    const openResizePopover = (): void => {
      closePopover();
      const currentWidth = Math.round(img.getBoundingClientRect().width);
      if (naturalWidth <= 0) {
        naturalWidth = img.naturalWidth || currentWidth || 400;
      }
      const panel = document.createElement("div");
      panel.className = "cm-md-image-resize-popover";

      const row = document.createElement("div");
      row.className = "cm-md-image-resize-row";
      const label = document.createElement("label");
      label.textContent = "Width";
      const slider = document.createElement("input");
      slider.type = "range";
      slider.min = "25";
      slider.max = "100";
      slider.value = String(
        Math.max(
          25,
          Math.min(100, Math.round((currentWidth / naturalWidth) * 100)),
        ),
      );
      const number = document.createElement("input");
      number.type = "number";
      number.min = "40";
      number.value = String(currentWidth);
      row.append(label, slider, number);

      const presets = document.createElement("div");
      presets.className = "cm-md-image-resize-presets";
      for (const percent of [25, 50, 75, 100]) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = `${String(percent)}%`;
        button.addEventListener("mousedown", (event) => {
          event.preventDefault();
          event.stopPropagation();
        });
        button.addEventListener("click", (event) => {
          event.preventDefault();
          event.stopPropagation();
          const next = Math.max(40, Math.round((naturalWidth * percent) / 100));
          img.width = next;
          if (keepAspect) {
            img.removeAttribute("height");
          }
          number.value = String(next);
          slider.value = String(percent);
          showSizeBadge(next);
        });
        presets.append(button);
      }

      const footer = document.createElement("div");
      footer.className = "cm-md-image-resize-footer";
      const aspect = document.createElement("label");
      const aspectInput = document.createElement("input");
      aspectInput.type = "checkbox";
      aspectInput.checked = keepAspect;
      aspectInput.addEventListener("change", () => {
        keepAspect = aspectInput.checked;
      });
      aspect.append(aspectInput, document.createTextNode("Keep aspect ratio"));
      const reset = document.createElement("button");
      reset.type = "button";
      reset.textContent = "Reset";
      reset.addEventListener("mousedown", (event) => {
        event.preventDefault();
        event.stopPropagation();
      });
      reset.addEventListener("click", (event) => {
        event.preventDefault();
        event.stopPropagation();
        closePopover();
        hideSizeBadge();
        applyAlt(null, this.alt);
      });
      footer.append(aspect, reset);

      const commitWidth = (next: number): void => {
        const width = Math.max(40, Math.round(next));
        img.width = width;
        if (keepAspect) {
          img.removeAttribute("height");
        }
        number.value = String(width);
        slider.value = String(
          Math.max(
            25,
            Math.min(100, Math.round((width / naturalWidth) * 100)),
          ),
        );
        showSizeBadge(width);
      };

      slider.addEventListener("input", () => {
        commitWidth((naturalWidth * Number(slider.value)) / 100);
      });
      slider.addEventListener("change", () => {
        applyAlt(Math.round(img.width), this.alt);
        hideSizeBadge();
      });
      number.addEventListener("change", () => {
        const next = Number(number.value);
        if (!Number.isFinite(next) || next <= 0) {
          return;
        }
        commitWidth(next);
        applyAlt(Math.round(img.width), this.alt);
        hideSizeBadge();
      });

      panel.append(row, presets, footer);
      wrap.append(panel);
      popover = panel;
    };

    overlay.append(
      iconButton("cm-md-image-action", "Resize", MENU_ICONS.resize, () => {
        openResizePopover();
      }),
      iconButton("cm-md-image-action", "Edit alt text", MENU_ICONS.alt, () => {
        const next = window.prompt("Alt text", this.alt);
        if (next === null) {
          return;
        }
        applyAlt(this.width, next);
      }),
      iconButton("cm-md-image-action", "Reset size", MENU_ICONS.reset, () => {
        applyAlt(null, this.alt);
      }),
      iconButton(
        "cm-md-image-action is-danger",
        "Remove image",
        MENU_ICONS.trash,
        () => {
          view.dispatch({
            changes: { from: this.from, to: this.to, insert: "" },
          });
        },
      ),
    );

    const handle = document.createElement("span");
    handle.className = "cm-md-image-handle";
    handle.title = "Drag to resize";
    handle.innerHTML = MENU_ICONS.resize;
    handle.addEventListener("mousedown", (event) => {
      event.preventDefault();
      event.stopPropagation();
      closePopover();
      handle.classList.add("is-dragging");
      const startX = event.clientX;
      const startWidth = img.getBoundingClientRect().width;
      if (naturalWidth <= 0) {
        naturalWidth = img.naturalWidth || startWidth || 400;
      }
      const onMove = (moveEvent: MouseEvent): void => {
        const next = Math.max(
          40,
          Math.round(startWidth + (moveEvent.clientX - startX)),
        );
        img.width = next;
        if (keepAspect) {
          img.removeAttribute("height");
        }
        showSizeBadge(next);
      };
      const onUp = (): void => {
        window.removeEventListener("mousemove", onMove);
        window.removeEventListener("mouseup", onUp);
        handle.classList.remove("is-dragging");
        applyAlt(img.width);
        hideSizeBadge();
      };
      window.addEventListener("mousemove", onMove);
      window.addEventListener("mouseup", onUp);
    });

    const select = (): void => {
      wrap.classList.add("is-selected");
    };
    const deselect = (): void => {
      wrap.classList.remove("is-selected");
      closePopover();
      hideSizeBadge();
    };

    wrap.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      document.querySelectorAll(".cm-md-image.is-selected").forEach((node) => {
        node.classList.remove("is-selected");
      });
      select();
    });
    wrap.addEventListener("focus", () => {
      select();
    });
    wrap.addEventListener("blur", () => {
      window.setTimeout(() => {
        if (!wrap.contains(document.activeElement)) {
          deselect();
        }
      }, 0);
    });
    wrap.addEventListener("keydown", (event) => {
      if (event.key === "Escape") {
        deselect();
        view.focus();
      }
    });

    wrap.append(img, overlay, handle);
    return wrap;
  }

  override ignoreEvent(event: Event): boolean {
    const target = event.target;
    if (!(target instanceof HTMLElement)) {
      return false;
    }
    return (
      target.tagName === "BUTTON" ||
      target.tagName === "INPUT" ||
      target.classList.contains("cm-md-image-handle") ||
      target.closest(".cm-md-image-overlay") !== null ||
      target.closest(".cm-md-image-resize-popover") !== null
    );
  }
}

export function buildImageWidget(
  rawAlt: string,
  src: string,
  from: number,
  to: number,
  resolveSrc: (markdownSrc: string) => string,
): ImageWidget {
  const parsed = parseLorendocImageAlt(rawAlt);
  return new ImageWidget(
    parsed.alt,
    src,
    resolveSrc(src),
    from,
    to,
    parsed.width,
    parsed.height,
  );
}

export class CodeLanguageWidget extends WidgetType {
  constructor(
    readonly language: string,
    readonly fenceFrom: number,
    readonly fenceTo: number,
    readonly blockFrom: number,
    readonly blockTo: number,
    readonly hasTitle: boolean,
    readonly hasDescription: boolean,
  ) {
    super();
  }

  override eq(other: CodeLanguageWidget): boolean {
    return (
      other.language === this.language &&
      other.fenceFrom === this.fenceFrom &&
      other.fenceTo === this.fenceTo &&
      other.blockFrom === this.blockFrom &&
      other.blockTo === this.blockTo &&
      other.hasTitle === this.hasTitle &&
      other.hasDescription === this.hasDescription
    );
  }

  override toDOM(view: EditorView): HTMLElement {
    const wrap = document.createElement("div");
    wrap.className = "cm-md-code-chrome";
    wrap.contentEditable = "false";
    wrap.dataset.fenceFrom = String(this.blockFrom);

    const header = document.createElement("div");
    header.className = "cm-md-code-header";

    const current = this.language.trim().length > 0 ? this.language : "plain";
    const langButton = document.createElement("button");
    langButton.type = "button";
    langButton.className = "cm-md-code-lang";
    langButton.setAttribute("aria-label", "Code language");
    langButton.title = "Language";
    const langLabel = document.createElement("span");
    langLabel.textContent = current;
    const chevron = document.createElement("span");
    chevron.className = "cm-md-code-lang-chevron";
    chevron.innerHTML = MENU_ICONS.chevron;
    langButton.append(langLabel, chevron);

    const applyLanguage = (raw: string): void => {
      const next = raw.trim() === "plain" ? "" : raw.trim();
      const line = view.state.doc.lineAt(this.fenceFrom);
      const match = /^(```+|~~~+)(\S*)(.*)$/u.exec(line.text);
      if (match === null) {
        return;
      }
      const insert = `${match[1] ?? "```"}${next}${match[3] ?? ""}`;
      view.dispatch({
        changes: { from: line.from, to: line.to, insert },
      });
    };

    langButton.addEventListener("mousedown", (event) => {
      event.preventDefault();
      event.stopPropagation();
    });
    langButton.addEventListener("click", (event) => {
      event.preventDefault();
      event.stopPropagation();
      const options = listCodeLanguageOptions();
      const items: MenuItem[] = options.map((lang) => ({
        label: lang,
        run: () => {
          applyLanguage(lang);
        },
      }));
      const menu = openFloatingMenu(langButton, items, {
        className: "ld-menu is-floating cm-md-code-menu",
        align: "start",
      });
      const dismiss = (): void => {
        menu.remove();
        view.scrollDOM.removeEventListener("scroll", dismiss);
      };
      view.scrollDOM.addEventListener("scroll", dismiss, { passive: true });
    });

    const actions = document.createElement("div");
    actions.className = "cm-md-code-actions";

    const copy = iconButton(
      "cm-md-code-copy",
      "Copy code",
      MENU_ICONS.copy,
      () => {
        const body = codeBlockBodyText(view.state.doc, this.blockFrom);
        void navigator.clipboard.writeText(body);
        copy.title = "Copied";
        window.setTimeout(() => {
          copy.title = "Copy code";
        }, 1200);
      },
    );

    const more = iconButton(
      "cm-md-code-more",
      "Code block options",
      MENU_ICONS.more,
      () => {
        const items: MenuItem[] = [
          {
            label: this.hasTitle ? "Remove title" : "Add title",
            icon: MENU_ICONS.title,
            run: () => {
              if (this.hasTitle) {
                removeTitle(view, this.blockFrom);
              } else {
                addTitleOp(view, this.blockFrom);
              }
            },
          },
          {
            label: this.hasDescription
              ? "Remove description"
              : "Add description",
            icon: MENU_ICONS.description,
            run: () => {
              if (this.hasDescription) {
                removeDescription(view, this.blockFrom);
              } else {
                addDescription(view, this.blockFrom);
              }
            },
          },
          { kind: "separator" },
          {
            label: "Duplicate block",
            icon: MENU_ICONS.duplicate,
            run: () => {
              duplicateCodeBlock(view, this.blockFrom);
            },
          },
          {
            label: "Edit Markdown",
            icon: MENU_ICONS.markdown,
            run: () => {
              view.dispatch({
                selection: { anchor: this.blockFrom },
                effects: requestCodeSourceEffect.of(this.blockFrom),
              });
              view.focus();
            },
          },
          { kind: "separator" },
          {
            label: "Delete block",
            icon: MENU_ICONS.trash,
            danger: true,
            run: () => {
              deleteCodeBlock(view, this.blockFrom);
            },
          },
        ];
        const menu = openFloatingMenu(more, items, {
          className: "ld-menu is-floating cm-md-code-menu",
          align: "end",
        });
        const dismiss = (): void => {
          closeFloatingMenus();
          menu.remove();
          view.scrollDOM.removeEventListener("scroll", dismiss);
        };
        view.scrollDOM.addEventListener("scroll", dismiss, { passive: true });
      },
    );

    actions.append(copy, more);
    header.append(langButton, actions);
    wrap.append(header);
    return wrap;
  }

  override ignoreEvent(): boolean {
    return true;
  }
}

export class AnchorBadgeWidget extends WidgetType {
  constructor(readonly id: string) {
    super();
  }

  override eq(other: AnchorBadgeWidget): boolean {
    return other.id === this.id;
  }

  override toDOM(): HTMLElement {
    const span = document.createElement("span");
    span.className = "cm-md-anchor";
    span.textContent = `#${this.id}`;
    span.title = `Custom anchor: ${this.id}`;
    return span;
  }

  override ignoreEvent(): boolean {
    return true;
  }
}
