import type { Appearance } from "./appearance.js";

export interface ProjectRecord {
  appearance?: Appearance;
  title: string;
  slug: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectSummary extends ProjectRecord {
  pageCount: number;
}
