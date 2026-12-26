import type { RootContent, Root } from "mdast";

export type Range = { from: number; to: number };
export interface Warning extends Range {
  severity: "warning";
  code:
    | "UNKNOWN_EXTENSION"
    | "INVALID_MARKER"
    | "INVALID_ATTRIBUTE"
    | "INVALID_CHILDREN"
    | "UNCLOSED_CONTAINER"
    | "INVALID_NESTING"
    | "INVALID_HIGHLIGHT";
  message: string;
  line: number;
  column: number;
}
export type Warn = (
  code: Warning["code"],
  message: string,
  range: Range,
) => void;
export type Rule = "string" | "positive" | "flag" | "columns";
export const calloutTitles = {
  note: "Note",
  info: "Info",
  tip: "Tip",
  warning: "Warning",
  danger: "Danger",
} as const;
export type CalloutKind = keyof typeof calloutTitles;
const callout = {
  label: "optional",
  attributes: {},
  children: "markdown",
  defaults: {},
} as const;
const expandable = {
  ...callout,
  label: "required",
  children: "blocks",
} as const;
const group = { ...callout, label: "none" } as const;
export const registry = {
  note: callout,
  info: callout,
  tip: callout,
  warning: callout,
  danger: callout,
  accordion: {
    ...expandable,
    attributes: { open: "flag" },
    defaults: { open: false },
  },
  card: {
    ...callout,
    label: "required",
    attributes: { href: "string", icon: "string" },
  },
  cards: {
    ...group,
    children: "card",
    attributes: { columns: "columns" },
    defaults: { columns: 2 },
  },
  tabs: { ...group, children: "tab" },
  tab: expandable,
  "code-tabs": { ...group, children: "code" },
} as const;
export type Name = keyof typeof registry;
export type Value = string | number | boolean;
export interface Attribute extends Range {
  key: string;
  value: Value | undefined;
}
export interface Container {
  type: "extension";
  name: Name;
  label?: string;
  attributes: Attribute[];
  settings: Record<string, Value>;
  opening: Range;
  labelRange?: Range;
  body: Range;
  closing: Range;
  children: RootContent[];
  position: NonNullable<Root["position"]>;
}
declare module "mdast" {
  interface BlockContentMap {
    extension: Container;
  }
  interface RootContentMap {
    extension: Container;
  }
}

export function readAttributes(raw: string, offset: number): Attribute[] {
  const result: Attribute[] = [];
  const token =
    /([A-Za-z][A-Za-z0-9-]*)(?:=(?:"((?:[^"\\]|\\["\\])*)"|([0-9]+)))?(?=\s|$)/y;
  let i = 0;
  while (i < raw.length) {
    if (/\s/u.test(raw.charAt(i))) {
      i++;
      continue;
    }
    token.lastIndex = i;
    const match = token.exec(raw);
    const from = offset + i;
    if (!match) {
      const start = i;
      while (i < raw.length && !/\s/u.test(raw.charAt(i))) i++;
      result.push({
        key: raw.slice(start, i).split("=")[0] ?? "",
        value: undefined,
        from,
        to: offset + i,
      });
      continue;
    }
    i = token.lastIndex;
    const value =
      match[2] !== undefined
        ? match[2].replace(/\\(["\\])/gu, "$1")
        : match[3] !== undefined
          ? Number(match[3])
          : true;
    result.push({ key: match[1] ?? "", value, from, to: offset + i });
  }
  return result;
}

export function validate(
  attrs: Attribute[],
  rules: Record<string, Rule>,
  warn: Warn,
) {
  const settings: Record<string, Value> = {};
  for (const attr of attrs) {
    const { key, value } = attr;
    const rule = Object.hasOwn(rules, key) ? rules[key] : undefined;
    const valid =
      rule === "flag"
        ? value === true
        : rule === "string"
          ? typeof value === "string" && value.trim().length > 0
          : (rule === "columns" || rule === "positive") &&
            typeof value === "number" &&
            Number.isSafeInteger(value) &&
            value > 0 &&
            (rule !== "columns" || value <= 4);
    if (!valid || value === undefined || Object.hasOwn(settings, key)) {
      warn(
        "INVALID_ATTRIBUTE",
        "Invalid, unknown or duplicate attribute " + key,
        attr,
      );
    } else settings[key] = value;
  }
  return settings;
}
