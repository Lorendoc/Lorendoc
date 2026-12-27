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
import {
  openCodeSettings,
  settingsOf,
  updateCodeSettings,
} from "../visual/extensions/codeMetadata";
import { blocks, fenceAt } from "../visual/extensions/blocks";
import { mountDiagram } from "../../content/extensions/diagrams";
import { editDiagram } from "../visual/extensions/diagramEditor";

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

// CodeMirror replaces the widget after a dimension edit. Reopen only the
// panel for the image that initiated that transaction.
const resizePanels = new WeakMap<Element, () => void>();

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
    wrap.dataset.imageFrom = String(this.from);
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

    // The content column, not the file's intrinsic width, is the 100% reference.
    const availableWidth = (): number => {
      const content = view.contentDOM;
      const style = getComputedStyle(content);
      const padding =
        (parseFloat(style.paddingLeft) || 0) +
        (parseFloat(style.paddingRight) || 0);
      return Math.max(
        1,
        Math.round(content.clientWidth - padding) ||
          img.width ||
          img.naturalWidth ||
          400,
      );
    };
    let keepAspect = this.height === null;
    let fixedHeight = this.height;
    const preview = (width: number): void => {
      img.width = width;
      if (keepAspect || fixedHeight === null) img.removeAttribute("height");
      else img.height = fixedHeight;
    };
    let popover: HTMLElement | null = null;
    let sizeBadge: HTMLElement | null = null;

    const applyAlt = (
      nextWidth: number | null,
      nextAlt = this.alt,
      height = keepAspect ? null : fixedHeight,
    ): void => {
      const nextSerialized = serializeLorendocImageAlt({
        alt: nextAlt,
        width: nextWidth,
        height,
      });
      const insert = `![${nextSerialized}](${this.src})`;
      if (view.state.sliceDoc(this.from, this.to) !== insert) {
        view.dispatch({ changes: { from: this.from, to: this.to, insert } });
      }
    };

    const commitSize = (control: HTMLInputElement): void => {
      applyAlt(img.width);
      if (view.dom.contains(wrap)) return;
      const replacement = view.contentDOM.querySelector(
        '.cm-md-image[data-image-from="' + String(this.from) + '"]',
      );
      if (!replacement) return;
      resizePanels.get(replacement)?.();
      replacement
        .querySelector<HTMLInputElement>(
          'input[type="' + control.type + '"][name="' + control.name + '"]',
        )
        ?.focus({ preventScroll: true });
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
      sizeBadge.textContent = String(width) + " px";
    };

    const hideSizeBadge = (): void => {
      sizeBadge?.remove();
      sizeBadge = null;
    };

    const openResizePopover = (): void => {
      if (popover) {
        closePopover();
        return;
      }
      const panel = document.createElement("div");
      panel.className = "cm-md-image-resize-popover";
      const makeScale = (axis: "width" | "height", maximum: () => number) => {
        const output = document.createElement("output");
        const input = document.createElement("input");
        input.type = "range";
        input.name = axis;
        input.setAttribute("aria-label", "Image " + axis);
        input.min = "15";
        input.max = "100";
        const ticks = document.createElement("div");
        ticks.className = "cm-md-image-ticks";
        ticks.setAttribute("aria-hidden", "true");
        for (const mark of [15, 30, 50, 75, 100]) {
          const tick = document.createElement("span");
          tick.textContent = String(mark);
          tick.style.left = String(((mark - 15) * 100) / 85) + "%";
          ticks.append(tick);
        }
        const update = (pixels: number): void => {
          const percent = Math.round((pixels * 100) / maximum());
          input.value = String(percent);
          const title = axis === "width" ? "Width" : "Height";
          output.value =
            title +
            " " +
            String(percent) +
            "% \u00b7 " +
            String(pixels) +
            " px";
          input.setAttribute("aria-valuetext", output.value);
        };
        input.addEventListener("input", () => {
          const pixels = Math.max(
            1,
            Math.round((maximum() * Number(input.value)) / 100),
          );
          if (axis === "height") fixedHeight = pixels;
          preview(axis === "width" ? pixels : img.width);
          update(pixels);
        });
        input.addEventListener("change", () => {
          commitSize(input);
        });
        return { input, output, ticks, update };
      };
      const width = makeScale("width", availableWidth);
      const height = makeScale("height", () => {
        const ratio = img.naturalWidth
          ? img.naturalHeight / img.naturalWidth
          : 1;
        return Math.max(1, Math.round(availableWidth() * ratio));
      });
      const updateHeight = (): void => {
        height.output.hidden =
          height.input.hidden =
          height.ticks.hidden =
            keepAspect;
        if (fixedHeight !== null) height.update(fixedHeight);
      };
      const refresh = (): void => {
        width.update(
          Math.round(img.getBoundingClientRect().width) || img.width,
        );
        updateHeight();
      };
      refresh();
      if (!img.complete) img.addEventListener("load", refresh, { once: true });
      const aspect = document.createElement("label");
      const aspectInput = document.createElement("input");
      aspectInput.type = "checkbox";
      aspectInput.checked = keepAspect;
      aspectInput.addEventListener("change", () => {
        keepAspect = aspectInput.checked;
        fixedHeight = keepAspect
          ? null
          : Math.max(
              1,
              Math.round(img.getBoundingClientRect().height) || img.height,
            );
        if (keepAspect) {
          img.removeAttribute("height");
          if (this.height !== null) commitSize(aspectInput);
        }
        updateHeight();
      });
      aspect.append(aspectInput, document.createTextNode("Keep aspect ratio"));
      panel.append(
        width.output,
        width.input,
        width.ticks,
        aspect,
        height.output,
        height.input,
        height.ticks,
      );
      wrap.append(panel);
      popover = panel;
      wrap.classList.add("is-selected");
      width.input.focus({ preventScroll: true });
    };

    resizePanels.set(wrap, openResizePopover);
    overlay.addEventListener(
      "click",
      (event) => {
        if (!(
          event.target instanceof Element &&
          event.target.closest('[aria-label="Resize"]')
        ))
          closePopover();
      },
      true,
    );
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
        applyAlt(null, this.alt, null);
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
      const max = availableWidth();
      const onMove = (moveEvent: MouseEvent): void => {
        const next = Math.min(
          max,
          Math.max(
            Math.round(max * 0.15),
            Math.round(startWidth + moveEvent.clientX - startX),
          ),
        );
        preview(next);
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
      if (
        event.target instanceof Element &&
        event.target.closest(".cm-md-image-resize-popover")
      )
        return;
      event.preventDefault();
      event.stopPropagation();
      closePopover();
      wrap.focus({ preventScroll: true });
      select();
    });
    wrap.addEventListener("focusin", select);
    wrap.addEventListener("focusout", () => {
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
  private disposeDiagram?: () => void;
  constructor(
    readonly language: string,
    readonly fenceFrom: number,
    readonly fenceTo: number,
    readonly blockFrom: number,
    readonly blockTo: number,
    readonly hasTitle: boolean,
    readonly hasDescription: boolean,
    readonly metadataTitle?: string,
    readonly diagramSource?: string,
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
      other.metadataTitle === this.metadataTitle &&
      other.diagramSource === this.diagramSource &&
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
      const match = /^(\s*(?:```+|~~~+)[ \t]*)(\S*)(.*)$/u.exec(line.text);
      if (match === null) {
        return;
      }
      const language = next || (match[3]?.trim() ? "plaintext" : "");
      const insert = (match[1] ?? "") + language + (match[3] ?? "");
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
        checked: lang === current,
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
        const group = blocks(view.state.doc).find(
          (n) =>
            n.name === "code-tabs" &&
            n.body.from <= this.blockFrom &&
            this.blockFrom < n.body.to,
        );
        const items: MenuItem[] = [
          {
            label: "Code settings",
            run: () => {
              openCodeSettings(view, this.blockFrom, this.hasTitle);
            },
          },
          {
            label:
              this.hasTitle || this.metadataTitle
                ? "Remove title"
                : "Add title",
            icon: MENU_ICONS.title,
            run: () => {
              if (this.hasTitle) {
                removeTitle(view, this.blockFrom);
              } else if (this.metadataTitle) {
                const fence = fenceAt(view.state.doc, this.blockFrom);
                if (fence)
                  updateCodeSettings(view, fence, {
                    ...settingsOf(fence),
                    title: "",
                  });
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
            disabled:
              group?.children.filter((child) => child.type === "code")
                .length === 1,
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
    header.append(langButton);
    if (this.metadataTitle && !this.hasTitle) {
      const title = document.createElement("button");
      title.type = "button";
      title.className = "cm-md-fence-title";
      title.textContent = this.metadataTitle;
      title.title = "Edit code settings";
      title.onclick = () => {
        openCodeSettings(view, this.blockFrom, false);
      };
      header.append(title);
    }
    header.append(actions);
    wrap.append(header);
    if (this.diagramSource !== undefined) {
      const edit = document.createElement("button");
      edit.type = "button";
      edit.className = "ld-diagram-toggle";
      edit.textContent = "Edit diagram";
      edit.onclick = () => {
        editDiagram(view, this.blockFrom);
      };
      actions.prepend(edit);
      const pre = document.createElement("pre");
      pre.className = "cm-diagram-source";
      pre.textContent = this.diagramSource;
      wrap.append(pre);
      this.disposeDiagram = mountDiagram(pre, this.diagramSource, pre, () => {
        view.requestMeasure();
      });
    }
    return wrap;
  }

  override destroy() {
    this.disposeDiagram?.();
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
