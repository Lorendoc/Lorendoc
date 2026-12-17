const CUSTOM_ANCHOR_PATTERN = /\s*\{#([\p{L}][\p{L}\p{N}_:-]*)\}\s*$/u;
const INVALID_ANCHOR_PATTERN = /\s*\{#[^}]*\}\s*$/u;

export function isValidAnchorId(value: string): boolean {
  return /^[\p{L}][\p{L}\p{N}_:-]*$/u.test(value);
}

export function stripCustomAnchorSuffix(text: string): {
  text: string;
  customAnchor: string | null;
  invalid: boolean;
} {
  const match = CUSTOM_ANCHOR_PATTERN.exec(text);
  if (match !== null) {
    const customAnchor = match[1] ?? null;
    return {
      text: text.slice(0, match.index).trimEnd(),
      customAnchor,
      invalid: false,
    };
  }

  if (INVALID_ANCHOR_PATTERN.test(text)) {
    return {
      text,
      customAnchor: null,
      invalid: true,
    };
  }

  return {
    text,
    customAnchor: null,
    invalid: false,
  };
}

export function formatCustomAnchorSuffix(customAnchor: string | null): string {
  if (customAnchor === null || customAnchor.length === 0) {
    return "";
  }
  return ` {#${customAnchor}}`;
}
