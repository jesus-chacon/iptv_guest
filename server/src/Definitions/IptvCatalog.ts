export interface XtreamSource {
  url: URL;
  username: string;
  password: string;
}

export type MediaKind = "movie" | "series";

export interface CatalogCategory {
  kind: MediaKind;
  id: string;
  name: string;
  parentId: string | null;
}

export interface CatalogDetails {
  title: string | null;
  posterUrl: string | null;
  metadata: Record<string, string | null>;
}

export interface CatalogTitle extends CatalogDetails {
  id: string;
  title: string;
  categoryIds: string[];
}

export interface CatalogMovie extends CatalogTitle {
  extension: string | null;
}

export interface CatalogSeries extends CatalogTitle {
  seasons: CatalogSeason[];
}

export interface CatalogSeason extends CatalogDetails {
  number: number;
  episodes: CatalogEpisode[];
}

export interface CatalogEpisode extends CatalogDetails {
  id: string;
  number: number | null;
  extension: string | null;
}

export interface IptvCatalog {
  categories: CatalogCategory[];
  movies: CatalogMovie[];
  series: CatalogSeries[];
}
