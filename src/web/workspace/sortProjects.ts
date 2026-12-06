import type { ProjectRecord } from "../types";

export function sortProjects(items: ProjectRecord[]): ProjectRecord[] {
  return [...items].sort((left, right) =>
    left.title.localeCompare(right.title, undefined, { sensitivity: "base" }),
  );
}
