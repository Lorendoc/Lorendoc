import { randomBytes } from "node:crypto";

export const SHORT_ID_LENGTH = 10;
export const SHORT_ID_ALPHABET = "0123456789abcdefghjkmnpqrstvwxyz";

const SHORT_ID_PATTERN = new RegExp(
  `^[${SHORT_ID_ALPHABET}]{${String(SHORT_ID_LENGTH)}}$`,
);

export function createShortId(): string {
  const bytes = randomBytes(SHORT_ID_LENGTH);
  let result = "";

  for (const byte of bytes) {
    const character = SHORT_ID_ALPHABET[byte % SHORT_ID_ALPHABET.length];
    if (character === undefined) {
      throw new Error("Short ID alphabet lookup failed");
    }
    result += character;
  }

  return result;
}

export async function createUniqueShortId(
  exists: (id: string) => boolean | Promise<boolean>,
  maxAttempts = 32,
): Promise<string> {
  for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
    const candidate = createShortId();
    if (!(await exists(candidate))) {
      return candidate;
    }
  }

  throw new Error("Failed to allocate a unique short identifier");
}

export function isShortId(value: string): boolean {
  return SHORT_ID_PATTERN.test(value);
}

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

export function isValidProjectSlug(value: string): boolean {
  return (
    value.length >= PROJECT_SLUG_MIN_LENGTH &&
    value.length <= PROJECT_SLUG_MAX_LENGTH &&
    PROJECT_SLUG_PATTERN.test(value) &&
    !RESERVED_PROJECT_SLUGS.has(value)
  );
}
