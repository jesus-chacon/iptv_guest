import type {
  CatalogCategory,
  CatalogDetails,
  CatalogEpisode,
  CatalogMovie,
  CatalogSeason,
  CatalogSeries,
  CatalogTitle,
  IptvCatalog,
  MediaKind,
  XtreamSource,
} from "../Definitions/IptvCatalog.js";

type XtreamObject = Record<string, unknown>;

type XtreamAction =
  | "get_vod_categories"
  | "get_series_categories"
  | "get_vod_streams"
  | "get_series"
  | "get_series_info";

const MAX_SERIES_REQUESTS = 4;
const REQUEST_TIMEOUT_MS = 30_000;

const text = (value: unknown): string | null =>
  typeof value === "string" && value.trim() ? value.trim() : null;

const numberText = (value: unknown): string | null =>
  typeof value === "number" && Number.isFinite(value) ? String(value) : text(value);

const nonNegativeInteger = (value: unknown): number | null => {
  const raw = numberText(value);
  const number = Number(raw);

  return raw && /^\d+$/.test(raw) && Number.isSafeInteger(number) ? number : null;
};

const asObject = (value: unknown): XtreamObject | null =>
  value && typeof value === "object" && !Array.isArray(value) ? (value as XtreamObject) : null;

const requiredObject = (value: unknown, action: XtreamAction): XtreamObject => {
  const object = asObject(value);

  if (!object) {
    throw new Error(`Xtream devolvió datos no válidos para ${action}.`);
  }

  return object;
};

const readRows = (value: unknown, action: XtreamAction): XtreamObject[] => {
  const object = asObject(value);
  const keys = object ? Object.keys(object) : [];
  const rows =
    object && keys.length && keys.every((key) => /^\d+$/.test(key)) ? Object.values(object) : value;

  if (!Array.isArray(rows)) {
    throw new Error(`Xtream devolvió un listado no válido para ${action}.`);
  }

  return rows.map((entry) => requiredObject(entry, action));
};

const optionalId = (value: unknown): string | null => {
  if (typeof value === "number" && !Number.isSafeInteger(value)) {
    return null;
  }

  const id = numberText(value);

  return id && /^\d+$/.test(id) && !/^0+$/.test(id) ? id.replace(/^0+/, "") : null;
};

const requiredId = (value: unknown, action: XtreamAction): string => {
  const id = optionalId(value);

  if (id === null) {
    throw new Error(`Xtream devolvió un identificador no válido para ${action}.`);
  }

  return id;
};

const byId = <T extends { id: string }>(entries: T[]): T[] =>
  [...new Map(entries.map((entry) => [entry.id, entry] as const)).values()];

const requiredTitle = (value: string | null, action: XtreamAction): string => {
  if (!value) {
    throw new Error(`Xtream devolvió un título vacío para ${action}.`);
  }

  return value;
};

const readPoster = (value: unknown, source: XtreamSource): string | null => {
  const raw = text(value);
  const url = raw ? URL.parse(raw) : null;

  if (!url || !["https:", "http:"].includes(url.protocol) || url.username || url.password) {
    return null;
  }

  const hasCredentials = [...url.searchParams].some(
    ([key, value]) => /^(username|password|token|auth)$/i.test(key) || value === source.password
  );
  const path = url.pathname.split("/");

  if (hasCredentials || path.includes(encodeURIComponent(source.password))) {
    return null;
  }

  return url.href;
};

const readDetails = (row: XtreamObject, source: XtreamSource): CatalogDetails => ({
  title: text(row.name) ?? text(row.title),
  posterUrl:
    readPoster(row.stream_icon, source) ??
    readPoster(row.cover, source) ??
    readPoster(row.cover_big, source) ??
    readPoster(row.movie_image, source),
  metadata: {
    plot: text(row.plot) ?? text(row.overview) ?? text(row.description),
    year: numberText(row.year),
    releaseDate:
      text(row.release_date) ?? text(row.releaseDate) ?? text(row.releasedate) ?? text(row.air_date),
    genre: text(row.genre),
    cast: text(row.cast),
    director: text(row.director),
    rating: numberText(row.rating),
    duration: numberText(row.duration) ?? numberText(row.episode_run_time),
    durationSeconds: numberText(row.duration_secs),
    added: numberText(row.added),
    lastModified: numberText(row.last_modified),
    tmdbId: numberText(row.tmdb_id),
  },
});

const readTitle = (
  row: XtreamObject,
  source: XtreamSource,
  action: "get_vod_streams" | "get_series"
): CatalogTitle => {
  const details = readDetails(row, source);
  const isMovie = action === "get_vod_streams";
  const id = requiredId(isMovie ? row.stream_id : row.series_id, action);
  const mediaName = isMovie ? "Película" : "Serie";
  const suppliedCategories = Array.isArray(row.category_ids) ? row.category_ids : [];
  const categoryIds = [row.category_id, ...suppliedCategories].flatMap((value) => optionalId(value) ?? []);

  return {
    ...details,
    id,
    title: details.title ?? `${mediaName} sin título (${id})`,
    categoryIds: [...new Set(categoryIds)],
  };
};

const readCategories = (value: unknown, kind: MediaKind): CatalogCategory[] => {
  const action = kind === "movie" ? "get_vod_categories" : "get_series_categories";

  return byId(
    readRows(value, action).map((row) => ({
      kind,
      id: requiredId(row.category_id, action),
      name: requiredTitle(text(row.category_name), action),
      parentId: optionalId(row.parent_id),
    }))
  );
};

const readSeasons = (details: XtreamObject, source: XtreamSource, seriesId: string): CatalogSeason[] => {
  const action = "get_series_info";
  const seasons = new Map<number, CatalogSeason>();
  const seasonList = asObject(details.seasons);
  const hasEmptySeasonList = seasonList && Object.keys(seasonList).length === 0;

  for (const row of readRows(hasEmptySeasonList ? [] : (details.seasons ?? []), action)) {
    const number = nonNegativeInteger(row.season_number);

    if (number === null) {
      throw new Error("Xtream devolvió una temporada sin número válido.");
    }

    seasons.set(number, { ...readDetails(row, source), number, episodes: [] });
  }

  let groups = details.episodes;

  if (!Array.isArray(groups) && !asObject(groups)) {
    const info = asObject(details.info);
    const hasSeriesInfo = info !== null && ("name" in info || "title" in info);
    const isEmpty = groups === undefined || groups === null;

    if (!hasSeriesInfo || !isEmpty) {
      const type = groups === null ? "null" : typeof groups;

      throw new Error(`Xtream devolvió episodios no válidos para la serie ${seriesId} (tipo ${type}).`);
    }

    // Some panels only include the episodes field once they add an available stream.
    groups = [];
  }

  const episodesById = new Map<string, { seasonNumber: number; episode: CatalogEpisode }>();

  for (const [groupNumber, entries] of Object.entries(groups as XtreamObject)) {
    const entry = asObject(entries);
    const isFlatEpisode = Array.isArray(groups) && entry !== null && "id" in entry;
    const rows = isFlatEpisode ? [entry] : readRows(entries, action);
    const groupSeason = isFlatEpisode ? null : nonNegativeInteger(groupNumber);

    for (const row of rows) {
      const seasonNumber = nonNegativeInteger(row.season ?? row.season_number) ?? groupSeason;

      if (seasonNumber === null) {
        throw new Error("Xtream devolvió un episodio sin temporada válida.");
      }

      const episode: CatalogEpisode = {
        ...readDetails({ ...asObject(row.info), ...row }, source),
        id: requiredId(row.id, action),
        number: nonNegativeInteger(row.episode_num),
        extension: text(row.container_extension),
      };

      episodesById.set(episode.id, { seasonNumber, episode });
    }
  }

  for (const { seasonNumber, episode } of episodesById.values()) {
    const season = seasons.get(seasonNumber) ?? {
      number: seasonNumber,
      title: null,
      posterUrl: null,
      metadata: {},
      episodes: [],
    };

    season.episodes.push(episode);
    seasons.set(seasonNumber, season);
  }

  return [...seasons.values()].sort((first, second) => first.number - second.number);
};

const requestXtream = async (
  source: XtreamSource,
  action: XtreamAction,
  signal: AbortSignal,
  seriesId?: string
): Promise<unknown> => {
  const url = new URL(source.url);

  url.searchParams.set("username", source.username);
  url.searchParams.set("password", source.password);
  url.searchParams.set("action", action);

  if (seriesId) {
    url.searchParams.set("series_id", seriesId);
  }

  const label = seriesId ? `${action} (serie ${seriesId})` : action;
  const response = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
  }).catch(() => {
    throw new Error(`Falló la conexión con Xtream para ${label}.`);
  });

  if (!response.ok) {
    await response.body?.cancel().catch(() => undefined);

    throw new Error(`Xtream devolvió HTTP ${response.status} para ${label}.`);
  }

  const payload: unknown = await response.json().catch(() => {
    throw new Error(`Xtream devolvió una respuesta JSON no válida para ${label}.`);
  });
  const user = asObject(asObject(payload)?.user_info);

  if (user && [0, "0", false, "false"].some((value) => value === user.auth)) {
    throw new Error("Xtream rechazó las credenciales.");
  }

  return payload;
};

export const downloadXtreamCatalog = async (
  source: XtreamSource,
  onSeriesProgress?: (completed: number, total: number) => void
): Promise<IptvCatalog> => {
  const controller = new AbortController();
  const request = (action: XtreamAction, seriesId?: string) =>
    requestXtream(source, action, controller.signal, seriesId);

  try {
    const [movieCategories, seriesCategories, movieList, seriesList] = await Promise.all([
      request("get_vod_categories"),
      request("get_series_categories"),
      request("get_vod_streams"),
      request("get_series"),
    ]);
    const categories = [
      ...readCategories(movieCategories, "movie"),
      ...readCategories(seriesCategories, "series"),
    ];
    const movies: CatalogMovie[] = byId(
      readRows(movieList, "get_vod_streams").map((row) => ({
        ...readTitle(row, source, "get_vod_streams"),
        extension: text(row.container_extension),
      }))
    );
    const titles = byId(
      readRows(seriesList, "get_series").map((row) => readTitle(row, source, "get_series"))
    );
    const series: CatalogSeries[] = new Array(titles.length);
    let nextIndex = 0;
    let completed = 0;

    onSeriesProgress?.(completed, titles.length);

    const readSeriesDetails = async () => {
      while (!controller.signal.aborted && nextIndex < titles.length) {
        const index = nextIndex++;
        const title = titles[index];
        const details = asObject(await request("get_series_info", title.id));

        if (!details) {
          throw new Error(`Xtream devolvió una ficha no válida para la serie ${title.id}.`);
        }

        const info = readDetails(asObject(details.info) ?? {}, source);

        series[index] = {
          ...title,
          title: info.title ?? title.title,
          posterUrl: info.posterUrl ?? title.posterUrl,
          metadata: {
            ...title.metadata,
            ...Object.fromEntries(Object.entries(info.metadata).filter(([, value]) => value !== null)),
          },
          seasons: readSeasons(details, source, title.id),
        };

        completed++;
        onSeriesProgress?.(completed, titles.length);
      }
    };

    const workerCount = Math.min(titles.length, MAX_SERIES_REQUESTS);

    await Promise.all(Array.from({ length: workerCount }, readSeriesDetails));

    return { categories, movies, series };
  } catch (error) {
    controller.abort();

    throw error;
  }
};
