export interface ProjectRecord {
  title: string;
  slug: string;
  createdAt: string;
  updatedAt: string;
}

export interface ProjectSummary extends ProjectRecord {
  pageCount: number;
}
