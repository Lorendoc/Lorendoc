import { AppError } from "../storage/fs.js";

export interface Appearance {
  title?: string;
  description?: string;
  logo?: string;
  favicon?: string;
  theme?: "system" | "light" | "dark";
  accent?: string;
  width?: "standard" | "wide";
  navigation?: boolean;
  outline?: boolean;
  footer?: string;
  headerLinks?: SiteLink[];
  footerLinks?: SiteLink[];
  baseUrl?: string;
}

interface SiteLink {
  label: string;
  url: string;
}

function invalid(field: string): never {
  throw new AppError(
    400,
    "INVALID_APPEARANCE",
    `Invalid site setting: ${field}`,
  );
}

function record(value: unknown, field: string): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value))
    return invalid(field);
  return value as Record<string, unknown>;
}

function webUrl(value: unknown, field: string): string {
  if (typeof value !== "string" || value.length > 2048) return invalid(field);
  const url = URL.parse(value);
  if (
    !url ||
    !["http:", "https:"].includes(url.protocol) ||
    url.username ||
    url.password
  )
    return invalid(field);
  if (field === "baseUrl" && (url.search || url.hash)) return invalid(field);
  return url.href;
}

export function parseAppearance(input: unknown): Appearance {
  const values = record(input, "appearance");
  const result: Appearance = {};
  for (const [field, value] of Object.entries(values)) {
    switch (field) {
      case "title":
      case "description":
      case "footer":
        if (
          typeof value !== "string" ||
          value.length > (field === "title" ? 120 : 500)
        )
          invalid(field);
        if (value.trim()) result[field] = value.trim();
        break;
      case "logo":
      case "favicon":
        if (
          typeof value !== "string" ||
          !/^[a-z0-9][a-z0-9._-]{0,194}\.(?:png|jpe?g|webp|gif|ico)$/iu.test(
            value,
          )
        )
          invalid(field);
        result[field] = value;
        break;
      case "theme":
        if (value !== "system" && value !== "light" && value !== "dark")
          invalid(field);
        result.theme = value;
        break;
      case "accent":
        if (typeof value !== "string" || !/^#[a-f0-9]{6}$/iu.test(value))
          invalid(field);
        result.accent = value;
        break;
      case "width":
        if (value !== "standard" && value !== "wide") invalid(field);
        result.width = value;
        break;
      case "navigation":
      case "outline":
        if (typeof value !== "boolean") invalid(field);
        result[field] = value;
        break;
      case "headerLinks":
      case "footerLinks":
        if (!Array.isArray(value) || value.length > 10) invalid(field);
        result[field] = value.map((entry: unknown) => {
          const { label, url } = record(entry, field);
          if (typeof label !== "string" || !label.trim() || label.length > 120)
            invalid(field);
          return { label: label.trim(), url: webUrl(url, field) };
        });
        break;
      case "baseUrl":
        result.baseUrl = webUrl(value, field);
        break;
      default:
        invalid(field);
    }
  }
  return result;
}
