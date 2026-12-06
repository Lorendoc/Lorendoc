export const PROJECT_SLUG_MIN_LENGTH = 1;
export const PROJECT_SLUG_MAX_LENGTH = 64;
export const PROJECT_SLUG_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

const RESERVED_PROJECT_SLUGS = new Set([
  "con",
  "prn",
  "aux",
  "nul",
  "com1",
  "com2",
  "com3",
  "com4",
  "com5",
  "com6",
  "com7",
  "com8",
  "com9",
  "lpt1",
  "lpt2",
  "lpt3",
  "lpt4",
  "lpt5",
  "lpt6",
  "lpt7",
  "lpt8",
  "lpt9",
  "projects",
  "assets",
  "content",
  "api",
  "static",
  "health",
]);

const PROJECT_ICON_COLORS = [
  "#7c6cff",
  "#2f9e8f",
  "#d97706",
  "#db2777",
  "#2563eb",
  "#16a34a",
  "#9333ea",
  "#dc2626",
];

export function isValidProjectSlug(value: string): boolean {
  return (
    value.length >= PROJECT_SLUG_MIN_LENGTH &&
    value.length <= PROJECT_SLUG_MAX_LENGTH &&
    PROJECT_SLUG_PATTERN.test(value) &&
    !RESERVED_PROJECT_SLUGS.has(value)
  );
}

export function validateProjectSlug(value: string): string | null {
  const slug = value.trim().toLowerCase();
  if (slug.length === 0) {
    return "Project slug is required";
  }
  if (slug.length > PROJECT_SLUG_MAX_LENGTH) {
    return `Project slug must be at most ${String(PROJECT_SLUG_MAX_LENGTH)} characters`;
  }
  if (!PROJECT_SLUG_PATTERN.test(slug)) {
    return "Use lowercase letters, numbers, and hyphens only";
  }
  if (RESERVED_PROJECT_SLUGS.has(slug)) {
    return "This slug is reserved";
  }
  return null;
}

export function validateProjectTitle(value: string): string | null {
  if (value.trim().length === 0) {
    return "Project name is required";
  }
  return null;
}

export function projectInitials(title: string): string {
  const parts = title
    .trim()
    .split(/\s+/)
    .filter((part) => part.length > 0);

  if (parts.length === 0) {
    return "?";
  }

  const first = parts[0]?.[0];
  const second = parts.length > 1 ? parts[1]?.[0] : parts[0]?.[1];
  return `${first ?? "?"}${second ?? ""}`.toUpperCase();
}

export function projectAccentColor(slug: string): string {
  let hash = 0;
  for (const character of slug) {
    hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  }
  return PROJECT_ICON_COLORS[hash % PROJECT_ICON_COLORS.length] ?? "#7c6cff";
}
