import type { Element, ElementContent, Root as HastRoot } from "hast";
import { createHighlighter, type Highlighter } from "shiki";

import {
  DIAGNOSTIC_CODES,
  MAX_HIGHLIGHT_BLOCKS,
  MAX_HIGHLIGHT_CODE_CHARS,
  type Diagnostic,
} from "./types.js";

const LIGHT_THEME = "github-light";
const DARK_THEME = "github-dark";

const LANGUAGE_ALIASES: Record<string, string> = {
  rs: "rust",
  rust: "rust",
  go: "go",
  golang: "go",
  c: "c",
  "c++": "cpp",
  cpp: "cpp",
  cxx: "cpp",
  "c#": "csharp",
  csharp: "csharp",
  cs: "csharp",
  java: "java",
  js: "javascript",
  javascript: "javascript",
  jsx: "javascript",
  ts: "typescript",
  typescript: "typescript",
  tsx: "typescript",
  py: "python",
  python: "python",
  dart: "dart",
  bash: "bash",
  sh: "bash",
  shell: "bash",
  shellscript: "bash",
  zsh: "bash",
  ps1: "powershell",
  powershell: "powershell",
  pwsh: "powershell",
  sql: "sql",
  html: "html",
  css: "css",
  json: "json",
  yaml: "yaml",
  yml: "yaml",
  toml: "toml",
  xml: "xml",
  md: "markdown",
  markdown: "markdown",
  dockerfile: "dockerfile",
  docker: "dockerfile",
  plaintext: "plaintext",
  text: "plaintext",
  txt: "plaintext",
  plain: "plaintext",
};

const SUPPORTED_LANGUAGES = new Set([
  "rust",
  "go",
  "c",
  "cpp",
  "csharp",
  "java",
  "javascript",
  "typescript",
  "python",
  "dart",
  "bash",
  "powershell",
  "sql",
  "html",
  "css",
  "json",
  "yaml",
  "toml",
  "xml",
  "markdown",
  "dockerfile",
]);

let highlighterPromise: Promise<Highlighter> | undefined;
const loadedLanguages = new Set<string>();

export async function applySyntaxHighlighting(
  tree: HastRoot,
  diagnostics: Diagnostic[],
): Promise<void> {
  const targets: Element[] = [];
  collectCodeBlocks(tree, targets);

  let highlightedCount = 0;

  for (const pre of targets) {
    const code = pre.children.find(
      (child): child is Element =>
        child.type === "element" && child.tagName === "code",
    );
    if (code === undefined) {
      continue;
    }

    const source = hastToText(code);
    const languageClass = classNames(code).find((value) =>
      value.startsWith("language-"),
    );
    const rawLanguage =
      languageClass === undefined
        ? "plaintext"
        : languageClass.slice("language-".length).trim().toLowerCase();
    if (rawLanguage === "mermaid") continue;
    const resolved = resolveLanguage(rawLanguage);

    if (resolved === undefined) {
      diagnostics.push({
        severity: "warning",
        code: DIAGNOSTIC_CODES.UNKNOWN_CODE_LANGUAGE,
        message: `Unknown code language "${rawLanguage}" fell back to plaintext`,
      });
      continue;
    }

    if (resolved === "plaintext") {
      continue;
    }

    if (source.length > MAX_HIGHLIGHT_CODE_CHARS) {
      diagnostics.push({
        severity: "warning",
        code: DIAGNOSTIC_CODES.UNKNOWN_CODE_LANGUAGE,
        message: "Code block exceeded highlighting size limit",
      });
      continue;
    }

    if (highlightedCount >= MAX_HIGHLIGHT_BLOCKS) {
      diagnostics.push({
        severity: "warning",
        code: DIAGNOSTIC_CODES.UNKNOWN_CODE_LANGUAGE,
        message: "Too many code blocks for syntax highlighting in one document",
      });
      continue;
    }

    const highlighter = await getHighlighter();
    await ensureLanguage(highlighter, resolved);

    const highlighted = highlighter.codeToHast(source, {
      lang: resolved,
      themes: {
        light: LIGHT_THEME,
        dark: DARK_THEME,
      },
      defaultColor: false,
    });

    const highlightedPre = highlighted.children.find(
      (child): child is Element =>
        child.type === "element" && child.tagName === "pre",
    );
    if (highlightedPre === undefined) {
      continue;
    }

    const mergedProperties = {
      ...pre.properties,
      ...highlightedPre.properties,
    };
    delete mergedProperties.class;
    mergedProperties.className = mergeClassNames(
      classNames(pre),
      classNames(highlightedPre),
      [`language-${resolved}`],
    );
    pre.properties = mergedProperties;
    pre.children = highlightedPre.children;
    highlightedCount += 1;
  }
}

export async function warmupHighlighter(): Promise<void> {
  await getHighlighter();
}

function resolveLanguage(raw: string): string | undefined {
  if (raw.length === 0) {
    return "plaintext";
  }

  const aliased = LANGUAGE_ALIASES[raw] ?? raw;
  if (aliased === "plaintext") {
    return "plaintext";
  }

  if (SUPPORTED_LANGUAGES.has(aliased)) {
    return aliased;
  }

  return undefined;
}

async function getHighlighter(): Promise<Highlighter> {
  highlighterPromise ??= createHighlighter({
    themes: [LIGHT_THEME, DARK_THEME],
    langs: [],
  });
  return highlighterPromise;
}

async function ensureLanguage(
  highlighter: Highlighter,
  language: string,
): Promise<void> {
  if (loadedLanguages.has(language)) {
    return;
  }

  const loaded = highlighter.getLoadedLanguages();
  if (!loaded.includes(language)) {
    await highlighter.loadLanguage(language as never);
  }
  loadedLanguages.add(language);
}

function collectCodeBlocks(node: unknown, targets: Element[]): void {
  if (node === null || typeof node !== "object" || !("type" in node)) {
    return;
  }

  const current = node as {
    type: string;
    tagName?: string;
    children?: unknown[];
  };

  if (
    current.type === "element" &&
    current.tagName === "pre" &&
    Array.isArray(current.children)
  ) {
    targets.push(current as Element);
  }

  if (Array.isArray(current.children)) {
    for (const child of current.children) {
      collectCodeBlocks(child, targets);
    }
  }
}

function hastToText(node: Element | ElementContent): string {
  if (node.type === "text") {
    return node.value;
  }
  if (node.type !== "element" || !Array.isArray(node.children)) {
    return "";
  }
  return node.children.map((child) => hastToText(child)).join("");
}

function classNames(node: Element): string[] {
  const properties = node.properties;
  const values = [properties.className, properties.class];
  const result: string[] = [];
  for (const value of values) {
    if (Array.isArray(value)) {
      result.push(...value.map(String));
    } else if (typeof value === "string") {
      result.push(...value.split(/\s+/u).filter((entry) => entry.length > 0));
    }
  }
  return result;
}

function mergeClassNames(...groups: string[][]): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  for (const group of groups) {
    for (const entry of group) {
      if (entry.length === 0 || seen.has(entry)) {
        continue;
      }
      seen.add(entry);
      result.push(entry);
    }
  }
  return result;
}
