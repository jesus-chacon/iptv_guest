export type CatalogKind = "movies" | "series";
export type CatalogSort = "az" | "recent" | "rating";

export interface CatalogFilter {
  kind: CatalogKind;
  search: string;
  category: string | null;
  sort: CatalogSort;
  page: number;
}

export interface CatalogCategorySummary {
  id: string;
  name: string;
  count: number;
}

export interface CatalogItem {
  id: string;
  title: string;
  posterUrl: string | null;
  categoryIds: string[];
  year: number | null;
  rating: number | null;
  seasonCount: number;
  episodeCount: number;
}

export interface CatalogPage {
  kind: CatalogKind;
  items: CatalogItem[];
  categories: CatalogCategorySummary[];
  counts: Record<CatalogKind, number>;
  total: number;
  page: number;
  pageSize: number;
}

export interface CatalogSeasonSummary {
  number: number;
  title: string | null;
  episodeCount: number;
}

export interface CatalogDetail extends CatalogItem {
  categoryNames: string[];
  plot: string | null;
  cast: string | null;
  director: string | null;
  genre: string | null;
  durationMinutes: number | null;
  extension: string | null;
  seasons: CatalogSeasonSummary[];
}

export interface CatalogEpisodeSummary {
  id: string;
  number: number | null;
  title: string | null;
  extension: string | null;
  plot: string | null;
  durationMinutes: number | null;
}
