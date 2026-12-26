import { languages } from "@codemirror/language-data";

/** Canonical language ids for Visual code-block chrome (from CM language-data). */
export function listCodeLanguageOptions(): string[] {
  const ids = new Set<string>();
  for (const language of languages) {
    ids.add(language.name.toLowerCase());
    for (const alias of language.alias) {
      ids.add(alias.toLowerCase());
    }
  }
  return ["plain", ...Array.from(ids).sort((a, b) => a.localeCompare(b))];
}
