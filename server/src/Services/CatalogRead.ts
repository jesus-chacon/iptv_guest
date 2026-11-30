import type { DatabaseSync } from "node:sqlite";

import type { DownloadTarget } from "../Definitions/Downloads.js";
import type {
  CatalogCategorySummary,
  CatalogDetail,
  CatalogEpisodeSummary,
  CatalogFilter,
  CatalogItem,
  CatalogKind,
  CatalogPage,
  CatalogSeasonSummary,
  CatalogSort,
} from "../Definitions/CatalogRead.js";

type Metadata = Record<string, string | null>;

interface TitleRow extends Omit<CatalogItem, "categoryIds" | "rating" | "year"> {
  categoryIds: string;
  metadata: string;
}

type EpisodeRow = Omit<CatalogEpisodeSummary, "plot" | "durationMinutes"> & { metadata: string };

const PAGE_SIZE = 24;
const TABLES = { movies: "iptv_movies", series: "iptv_series" } satisfies Record<CatalogKind, string>;
const TITLE_ORDER = "catalog_title_key(t.title), t.title, t.provider_id";
const TITLE_FILTER = `
  WHERE instr(catalog_title_key(t.title), catalog_title_key(?)) > 0
    AND (? IS NULL OR EXISTS (SELECT 1 FROM json_each(t.category_ids) WHERE value = ?))
`;

const titleColumns = (kind: CatalogKind) => {
  const counts =
    kind === "series"
      ? `(SELECT COUNT(*) FROM iptv_seasons WHERE series_id = t.provider_id) AS seasonCount,
         (SELECT COUNT(*) FROM iptv_episodes WHERE series_id = t.provider_id) AS episodeCount`
      : "0 AS seasonCount, 0 AS episodeCount";

  return `t.provider_id AS id, t.title, t.poster_url AS posterUrl, t.category_ids AS categoryIds,
          t.metadata, ${counts}`;
};

const orderBy = (kind: CatalogKind, sort: CatalogSort): string => {
  const recentField = kind === "movies" ? "added" : "lastModified";

  switch (sort) {
    case "recent":
      return `CAST(json_extract(t.metadata, '$.${recentField}') AS INTEGER) DESC, ${TITLE_ORDER}`;
    case "rating":
      return `CAST(json_extract(t.metadata, '$.rating') AS REAL) DESC, ${TITLE_ORDER}`;
    default:
      return TITLE_ORDER;
  }
};

const positiveNumber = (value: string | null | undefined): number | null => {
  const number = Number(value);

  return Number.isFinite(number) && number > 0 ? number : null;
};

const minutes = (metadata: Metadata): number | null => {
  const seconds = positiveNumber(metadata.durationSeconds);

  if (seconds !== null) return Math.max(1, Math.round(seconds / 60));

  const clock = metadata.duration?.match(/^(\d+):(\d{2}):(\d{2})$/);

  if (clock) {
    const totalMinutes = Number(clock[1]) * 60 + Number(clock[2]) + Math.round(Number(clock[3]) / 60);

    return totalMinutes > 0 && Number.isFinite(totalMinutes) ? totalMinutes : null;
  }

  return positiveNumber(metadata.duration);
};

const toCatalogItem = (row: TitleRow): CatalogItem => {
  const metadata: Metadata = JSON.parse(row.metadata);
  const releaseYear = metadata.year?.match(/^\d{4}$/)?.[0] ?? metadata.releaseDate?.match(/^\d{4}/)?.[0];

  return {
    id: row.id,
    title: row.title,
    posterUrl: row.posterUrl,
    categoryIds: JSON.parse(row.categoryIds) as string[],
    year: positiveNumber(releaseYear),
    rating: positiveNumber(metadata.rating),
    seasonCount: row.seasonCount,
    episodeCount: row.episodeCount,
  };
};

export const createCatalogReader = (database: DatabaseSync) => {
  database.function("catalog_title_key", { deterministic: true }, (value) =>
    typeof value === "string" ? value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase() : ""
  );

  const hasCatalog = () =>
    database.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'iptv_movies'").get() !==
    undefined;
  const categoryKind = (kind: CatalogKind) => (kind === "movies" ? "movie" : "series");

  const getPage = ({ kind, search, category, sort, page }: CatalogFilter): CatalogPage => {
    if (!hasCatalog()) {
      return {
        kind,
        items: [],
        categories: [],
        counts: { movies: 0, series: 0 },
        total: 0,
        page: 1,
        pageSize: PAGE_SIZE,
      };
    }

    const table = TABLES[kind];
    const params = [search, category, category];
    const total = Number(
      database.prepare(`SELECT COUNT(*) AS total FROM ${table} t ${TITLE_FILTER}`).get(...params)?.total
    );
    const currentPage = Math.min(page, Math.max(1, Math.ceil(total / PAGE_SIZE)));
    const rows = database
      .prepare(`SELECT ${titleColumns(kind)} FROM ${table} t ${TITLE_FILTER}
                ORDER BY ${orderBy(kind, sort)} LIMIT ? OFFSET ?`)
      .all(...params, PAGE_SIZE, (currentPage - 1) * PAGE_SIZE) as unknown as TitleRow[];
    const categories = database
      .prepare(`
        SELECT c.provider_id AS id, c.name, COALESCE(totals.count, 0) AS count
        FROM iptv_categories c
        LEFT JOIN (
          SELECT j.value AS id, COUNT(*) AS count
          FROM ${table} t, json_each(t.category_ids) j
          GROUP BY j.value
        ) totals ON totals.id = c.provider_id
        WHERE c.kind = ?
        ORDER BY catalog_title_key(c.name), c.provider_id
      `)
      .all(categoryKind(kind)) as unknown as CatalogCategorySummary[];
    const totals = database
      .prepare(`
      SELECT (SELECT COUNT(*) FROM iptv_movies) AS movies,
             (SELECT COUNT(*) FROM iptv_series) AS series
    `)
      .get();
    const counts = { movies: Number(totals?.movies ?? 0), series: Number(totals?.series ?? 0) };

    return {
      kind,
      items: rows.map(toCatalogItem),
      categories,
      counts,
      total,
      page: currentPage,
      pageSize: PAGE_SIZE,
    };
  };

  const getDetail = (kind: CatalogKind, id: string): CatalogDetail | null => {
    if (!hasCatalog()) return null;

    const extension = kind === "movies" ? "t.extension" : "NULL";
    const row = database
      .prepare(`SELECT ${titleColumns(kind)}, ${extension} AS extension FROM ${TABLES[kind]} t
                WHERE t.provider_id = ?`)
      .get(id) as unknown as (TitleRow & { extension: string | null }) | undefined;

    if (!row) return null;

    const metadata: Metadata = JSON.parse(row.metadata);
    const categoryNames = database
      .prepare(`SELECT name FROM iptv_categories
                WHERE kind = ? AND provider_id IN (SELECT value FROM json_each(?))
                ORDER BY catalog_title_key(name)`)
      .all(categoryKind(kind), row.categoryIds)
      .map(({ name }) => String(name));
    const seasons =
      kind === "series"
        ? (database
            .prepare(`SELECT s.season_number AS number, s.title,
                        (SELECT COUNT(*) FROM iptv_episodes e
                         WHERE e.series_id = s.series_id AND e.season_number = s.season_number) AS episodeCount
                      FROM iptv_seasons s WHERE s.series_id = ? ORDER BY s.season_number`)
            .all(id) as unknown as CatalogSeasonSummary[])
        : [];

    return {
      ...toCatalogItem(row),
      categoryNames,
      plot: metadata.plot ?? null,
      cast: metadata.cast ?? null,
      director: metadata.director ?? null,
      genre: metadata.genre ?? null,
      durationMinutes: minutes(metadata),
      extension: row.extension,
      seasons,
    };
  };

  const getEpisodes = (id: string, season: number): CatalogEpisodeSummary[] | null => {
    if (!hasCatalog()) return null;

    const exists = database
      .prepare("SELECT 1 FROM iptv_seasons WHERE series_id = ? AND season_number = ?")
      .get(id, season);

    if (!exists) return null;

    const rows = database
      .prepare(`SELECT provider_id AS id, episode_number AS number, title, extension, metadata FROM iptv_episodes
                WHERE series_id = ? AND season_number = ?
                ORDER BY episode_number IS NULL, episode_number, provider_id`)
      .all(id, season) as unknown as EpisodeRow[];

    return rows.map(({ id, number, title, extension, metadata: value }) => {
      const metadata: Metadata = JSON.parse(value);

      return {
        id,
        number,
        title,
        extension,
        plot: metadata.plot ?? null,
        durationMinutes: minutes(metadata),
      };
    });
  };

  const getMediaExtension = (target: DownloadTarget) => {
    if (!hasCatalog()) return null;

    const row = (
      target.kind === "movie"
        ? database.prepare("SELECT extension FROM iptv_movies WHERE provider_id = ?").get(target.itemId)
        : database
            .prepare("SELECT extension FROM iptv_episodes WHERE series_id = ? AND provider_id = ?")
            .get(target.seriesId, target.itemId)
    ) as { extension: string | null } | undefined;

    return row?.extension?.toLowerCase() ?? null;
  };

  return { getPage, getDetail, getEpisodes, getMediaExtension };
};
