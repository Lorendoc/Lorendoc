import type { Element } from "hast";
import type { Handler } from "mdast-util-to-hast";
import type { Diagnostic } from "../types.js";
import { accordion, card, cards } from "./containers.js";
import type {
  Container,
  Range,
} from "../../../shared/markdown/extensions/index.js";

import { calloutTitles as titles } from "../../../shared/markdown/extensions/index.js";
function calloutType(node: Container) {
  return Object.hasOwn(titles, node.name)
    ? titles[node.name as keyof typeof titles]
    : undefined;
}
export function extensionTitle(node: Container) {
  return node.label?.trim() || calloutType(node);
}

// Only built-in names can produce classes. All authored text goes through
// HAST text nodes, including the fallback for containers awaiting a renderer.
export function extensionHandler(
  source: string,
  diagnostics: Diagnostic[],
): Handler {
  const marker = ({ from, to }: Range): Element => ({
    type: "element",
    tagName: "p",
    properties: {},
    children: [{ type: "text", value: source.slice(from, to) }],
  });
  return (state, node: Container) => {
    const children = state.all(node);
    switch (node.name) {
      case "tabs":
      case "code-tabs":
        return {
          type: "element",
          tagName: "div",
          properties: {
            className:
              node.name === "tabs" ? ["ld-tabs"] : ["ld-tabs", "ld-code-tabs"],
          },
          children,
        };
      case "tab":
        return {
          type: "element",
          tagName: "div",
          properties: { className: ["ld-tab-panel"] },
          children: [
            {
              type: "element",
              tagName: "div",
              properties: { className: ["ld-tab-label"] },
              children: [{ type: "text", value: extensionTitle(node) ?? "" }],
            },
            ...children,
          ],
        };
      case "accordion":
        return accordion(node, children);
      case "card":
        return card(node, children, diagnostics);
      case "cards":
        return cards(node, children);
    }
    const type = calloutType(node);
    if (!type) return [marker(node.opening), ...children, marker(node.closing)];
    const title = extensionTitle(node) ?? type;
    return {
      type: "element",
      tagName: "div",
      properties: {
        className: ["ld-callout", "ld-callout-" + node.name],
        role: "note",
        ariaLabel: type,
      },
      children: [
        {
          type: "element",
          tagName: "div",
          properties: { className: ["ld-callout-title"] },
          children: [{ type: "text", value: title }],
        },
        {
          type: "element",
          tagName: "div",
          properties: { className: ["ld-callout-body"] },
          children,
        },
      ],
    };
  };
}
