import type { Element, ElementContent } from "hast";
import type { Container } from "../../../shared/markdown/extensions/index.js";
import { DIAGNOSTIC_CODES, type Diagnostic } from "../types.js";

export const cardIconClasses = [
  "book",
  "rocket",
  "code",
  "settings",
  "cloud",
  "github",
].map((name) => "ld-icon-" + name);

function div(classes: string[], children: ElementContent[]): Element {
  return {
    type: "element",
    tagName: "div",
    properties: { className: classes },
    children,
  };
}

export function accordion(
  node: Container,
  children: ElementContent[],
): Element {
  return {
    type: "element",
    tagName: "details",
    properties: {
      className: ["ld-accordion"],
      open: node.settings.open === true,
    },
    children: [
      {
        type: "element",
        tagName: "summary",
        properties: {},
        children: [{ type: "text", value: node.label?.trim() ?? "" }],
      },
      div(["ld-accordion-body"], children),
    ],
  };
}

export function cards(node: Container, children: ElementContent[]): Element {
  return div(
    ["ld-cards", "ld-cards-" + String(node.settings.columns)],
    children,
  );
}

export function card(
  node: Container,
  children: ElementContent[],
  diagnostics: Diagnostic[],
): Element {
  const { href, icon } = node.settings;
  const header: ElementContent[] = [];
  if (typeof icon === "string") {
    const cls = "ld-icon-" + icon;
    if (cardIconClasses.includes(cls)) {
      const badge = div(["ld-card-icon", cls], []);
      badge.properties.ariaHidden = "true";
      header.push(badge);
    } else {
      const { line, column } = node.position.start;
      diagnostics.push({
        severity: "warning",
        code: DIAGNOSTIC_CODES.UNKNOWN_CARD_ICON,
        message: "Unknown card icon: " + icon,
        line,
        column,
      });
    }
  }
  const title: ElementContent[] = [
    { type: "text", value: node.label?.trim() ?? "" },
  ];
  // Link only the label. Body links and controls remain separate focus targets.
  if (typeof href === "string" && href) {
    header.push({
      type: "element",
      tagName: "a",
      properties: { href },
      children: title,
    });
  } else header.push(...title);
  return div(
    ["ld-card"],
    [div(["ld-card-title"], header), div(["ld-card-body"], children)],
  );
}
