import { randomUUID } from "node:crypto";
import { join } from "node:path";

import type { DatabaseSync } from "node:sqlite";
import type {
  DownloadFailure,
  DownloadHistoryItem,
  DownloadJob,
  DownloadQueueItem,
  DownloadResultStatus,
  DownloadStatus,
  DownloadTarget,
  DownloadsOverview,
  EpisodeDownloadProgress,
  SeriesDownloadProgress,
} from "../Definitions/Downloads.js";

interface DownloadRow extends Omit<DownloadJob, "fileUrl"> {
  kind: DownloadTarget["kind"];
  relativePath: string;
}

interface OverviewRow extends DownloadRow {
  title: string | null;
  seriesId: string;
  seriesTitle: string | null;
  season: number | null;
  seasonTitle: string | null;
  episodeNumber: number | null;
  resultStatus: DownloadHistoryItem["result"]["status"] | null;
  finishedAt: string | null;
  resultError: DownloadFailure | null;
  position: number;
}

interface CatalogFile {
  title: string | null;
  extension: string | null;
  seriesTitle?: string;
  season?: number;
  episode?: number | null;
}

interface EpisodeDownloadRow {
  season: number | null;
  itemId: string | null;
  extension: string | null;
  status: DownloadStatus | null;
  bytesDownloaded: number | null;
  totalBytes: number | null;
}

const COLUMNS = `id, item_id AS itemId, status, bytes_downloaded AS bytesDownloaded,
  total_bytes AS totalBytes, error, kind, relative_path AS relativePath, extension`;

const DOWNLOAD_SCHEMA = `
  CREATE TABLE IF NOT EXISTS iptv_downloads (
    id TEXT PRIMARY KEY NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('movie', 'episode')),
    series_id TEXT NOT NULL,
    item_id TEXT NOT NULL,
    relative_path TEXT NOT NULL,
    extension TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('queued', 'downloading', 'completed', 'failed', 'cancelled')),
    bytes_downloaded INTEGER NOT NULL DEFAULT 0,
    total_bytes INTEGER,
    error TEXT,
    UNIQUE (kind, series_id, item_id)
  ) STRICT;

  CREATE TABLE IF NOT EXISTS iptv_download_results (
    download_id TEXT PRIMARY KEY NOT NULL REFERENCES iptv_downloads (id),
    status TEXT NOT NULL CHECK (status IN ('completed', 'failed', 'cancelled')),
    finished_at TEXT,
    error TEXT
  ) STRICT;
`;

const initializeDownloads = (database: DatabaseSync) => {
  database.exec("BEGIN IMMEDIATE");

  try {
    database.exec(DOWNLOAD_SCHEMA);

    const legacy = database
      .prepare(`
        SELECT 1 FROM sqlite_schema
        WHERE type = 'table' AND name IN ('iptv_downloads', 'iptv_download_results') AND instr(sql, ?) = 0
      `)
      .get("'cancelled'");

    if (legacy) {
      database.exec(`
        ALTER TABLE iptv_download_results RENAME TO iptv_download_results_previous;
        ALTER TABLE iptv_downloads RENAME TO iptv_downloads_previous;
        ${DOWNLOAD_SCHEMA}

        INSERT INTO iptv_downloads (
          rowid, id, kind, series_id, item_id, relative_path, extension, status, bytes_downloaded, total_bytes, error
        )
        SELECT rowid, id, kind, series_id, item_id, relative_path, extension, status, bytes_downloaded, total_bytes, error
        FROM iptv_downloads_previous;

        INSERT INTO iptv_download_results (download_id, status, finished_at, error)
        SELECT download_id, status, finished_at, error FROM iptv_download_results_previous;

        DROP TABLE iptv_download_results_previous;
        DROP TABLE iptv_downloads_previous;
      `);
    }

    database.exec(`
      INSERT INTO iptv_download_results (download_id, status, error)
      SELECT id, status, error FROM iptv_downloads WHERE status IN ('completed', 'failed', 'cancelled')
      ON CONFLICT (download_id) DO NOTHING;

      UPDATE iptv_downloads SET status = 'queued', bytes_downloaded = 0, total_bytes = NULL
      WHERE status = 'downloading';

      COMMIT;
    `);
  } catch (error) {
    database.exec("ROLLBACK");
    throw error;
  }
};

const safeName = (title: string | null, fallback: string) => {
  const cleaned = (title ?? "").replace(/[<>:"/\\|?*\p{C}]/gu, "_").trim();

  return (
    Array.from(cleaned)
      .slice(0, 45)
      .join("")
      .replace(/^[. ]+|[. ]+$/g, "") || fallback
  );
};

const numberLabel = (number: number) => String(number).padStart(2, "0");

const validExtension = (value: string | null) => {
  const extension = value?.toLowerCase();

  return extension && /^[a-z0-9]{1,8}$/.test(extension) ? extension : null;
};

const episodeStatus = ({ status, extension }: EpisodeDownloadRow) =>
  status ?? (validExtension(extension) ? "notQueued" : "unavailable");

const emptyProgress = (): EpisodeDownloadProgress => ({
  total: 0,
  notQueued: 0,
  queued: 0,
  downloading: 0,
  completed: 0,
  failed: 0,
  cancelled: 0,
  unavailable: 0,
});

export const toDownloadJob = (row: DownloadRow): DownloadJob => ({
  id: row.id,
  itemId: row.itemId,
  status: row.status,
  bytesDownloaded: row.bytesDownloaded,
  totalBytes: row.totalBytes,
  error: row.error,
  fileUrl: row.status === "completed" ? `/api/downloads/${row.id}/file` : null,
  extension: row.extension,
});

const toQueueItem = (row: OverviewRow): DownloadQueueItem => ({
  ...toDownloadJob(row),
  media:
    row.kind === "movie"
      ? { kind: "movie", title: row.title }
      : {
          kind: "episode",
          title: row.title,
          seriesId: row.seriesId,
          seriesTitle: row.seriesTitle,
          season: row.season,
          seasonTitle: row.seasonTitle,
          episodeNumber: row.episodeNumber,
        },
});

export const createDownloadStore = (database: DatabaseSync) => {
  initializeDownloads(database);

  const hasCatalog = () =>
    database.prepare("SELECT 1 FROM sqlite_schema WHERE type = 'table' AND name = 'iptv_movies'").get() !==
    undefined;

  const countActive = () =>
    (
      database
        .prepare("SELECT COUNT(*) AS count FROM iptv_downloads WHERE status IN ('queued', 'downloading')")
        .get() as { count: number }
    ).count;

  const getOverview = (): DownloadsOverview => {
    const catalog = hasCatalog();
    const mediaColumns = catalog
      ? `COALESCE(m.title, e.title) AS title, s.title AS seriesTitle, e.season_number AS season,
        n.title AS seasonTitle, e.episode_number AS episodeNumber`
      : `NULL AS title, NULL AS seriesTitle, NULL AS season, NULL AS seasonTitle, NULL AS episodeNumber`;
    const catalogJoins = catalog
      ? `LEFT JOIN iptv_movies m ON j.kind = 'movie' AND m.provider_id = j.itemId
        LEFT JOIN iptv_series s ON j.kind = 'episode' AND s.provider_id = j.seriesId
        LEFT JOIN iptv_episodes e ON j.kind = 'episode' AND e.series_id = j.seriesId AND e.provider_id = j.itemId
        LEFT JOIN iptv_seasons n ON n.series_id = e.series_id AND n.season_number = e.season_number`
      : "";
    const rows = database
      .prepare(`
        WITH jobs AS (SELECT ${COLUMNS}, series_id AS seriesId, rowid AS position FROM iptv_downloads)
        SELECT j.*, ${mediaColumns}, r.status AS resultStatus, r.finished_at AS finishedAt, r.error AS resultError
        FROM jobs j
        LEFT JOIN iptv_download_results r ON r.download_id = j.id
        ${catalogJoins}
        ORDER BY r.finished_at DESC, j.position DESC
      `)
      .all() as unknown as OverviewRow[];
    const pending: OverviewRow[] = [];
    const history: DownloadHistoryItem[] = [];
    let active: DownloadQueueItem | null = null;

    for (const row of rows) {
      if (row.status === "downloading") active = toQueueItem(row);
      if (row.status === "queued") pending.push(row);

      if (row.resultStatus) {
        history.push({
          ...toQueueItem(row),
          result: { status: row.resultStatus, finishedAt: row.finishedAt, error: row.resultError },
        });
      }
    }

    return { active, pending: pending.sort((a, b) => a.position - b.position).map(toQueueItem), history };
  };

  const get = (target: DownloadTarget) => {
    const seriesId = target.kind === "episode" ? target.seriesId : "";

    return database
      .prepare(`SELECT ${COLUMNS} FROM iptv_downloads WHERE kind = ? AND series_id = ? AND item_id = ?`)
      .get(target.kind, seriesId, target.itemId) as unknown as DownloadRow | undefined;
  };

  const getById = (id: string) =>
    database.prepare(`SELECT ${COLUMNS} FROM iptv_downloads WHERE id = ?`).get(id) as unknown as
      | DownloadRow
      | undefined;

  const listSeason = (seriesId: string, season: number) => {
    if (!hasCatalog()) return [];

    return database
      .prepare(`
        SELECT ${COLUMNS} FROM iptv_downloads
        WHERE kind = 'episode' AND series_id = ? AND item_id IN (
          SELECT provider_id FROM iptv_episodes WHERE series_id = ? AND season_number = ?
        )
      `)
      .all(seriesId, seriesId, season) as unknown as DownloadRow[];
  };

  const getCompleted = (id: string) =>
    database
      .prepare(
        "SELECT relative_path AS relativePath FROM iptv_downloads WHERE id = ? AND status = 'completed'"
      )
      .get(id) as { relativePath: string } | undefined;

  const requeue = (id: string) => {
    database
      .prepare(`
        UPDATE iptv_downloads SET status = 'queued', bytes_downloaded = 0, total_bytes = NULL, error = NULL
        WHERE id = ?
      `)
      .run(id);
  };

  const enqueue = (target: DownloadTarget) => {
    const existing = get(target);

    if (existing) {
      if (existing.status === "failed" || existing.status === "cancelled") {
        requeue(existing.id);

        return {
          ...existing,
          status: "queued",
          bytesDownloaded: 0,
          totalBytes: null,
          error: null,
        } satisfies DownloadRow;
      }

      return existing;
    }

    if (!hasCatalog()) return "media_not_found";

    const file = (target.kind === "movie"
      ? database.prepare("SELECT title, extension FROM iptv_movies WHERE provider_id = ?").get(target.itemId)
      : database
          .prepare(`
              SELECT e.title, e.extension, s.title AS seriesTitle,
                e.season_number AS season, e.episode_number AS episode
              FROM iptv_episodes AS e JOIN iptv_series AS s ON s.provider_id = e.series_id
              WHERE e.series_id = ? AND e.provider_id = ?
            `)
          .get(target.seriesId, target.itemId)) as unknown as CatalogFile | undefined;

    if (!file) return "media_not_found";

    const extension = validExtension(file.extension);

    if (!extension) return "format_unavailable";

    const season = numberLabel(file.season ?? 0);
    const episode = file.episode == null ? "" : `S${season}E${numberLabel(file.episode)} - `;
    const relativePath =
      target.kind === "movie"
        ? join("peliculas", `${safeName(file.title, "Película")} [${target.itemId}].${extension}`)
        : join(
            "series",
            `${safeName(file.seriesTitle ?? null, "Serie")} [${target.seriesId}]`,
            `Temporada ${season}`,
            `${episode}${safeName(file.title, "Episodio")} [${target.itemId}].${extension}`
          );
    const id = randomUUID();

    return database
      .prepare(`
        INSERT INTO iptv_downloads (id, kind, series_id, item_id, relative_path, extension, status)
        VALUES (?, ?, ?, ?, ?, ?, 'queued')
        RETURNING ${COLUMNS}
      `)
      .get(
        id,
        target.kind,
        target.kind === "episode" ? target.seriesId : "",
        target.itemId,
        relativePath,
        extension
      ) as unknown as DownloadRow;
  };

  const getEpisodeDownloadRows = (seriesId: string, season?: number) => {
    if (!hasCatalog()) return [];

    const filter = season === undefined ? "" : "AND s.season_number = ?";
    const params = season === undefined ? [seriesId] : [seriesId, season];

    return database
      .prepare(`
        SELECT s.season_number AS season, e.provider_id AS itemId, e.extension, d.status,
          d.bytes_downloaded AS bytesDownloaded, d.total_bytes AS totalBytes
        FROM iptv_series AS t
        LEFT JOIN iptv_seasons AS s ON s.series_id = t.provider_id
        LEFT JOIN iptv_episodes AS e ON e.series_id = s.series_id AND e.season_number = s.season_number
        LEFT JOIN iptv_downloads AS d ON d.kind = 'episode' AND d.series_id = e.series_id
          AND d.item_id = e.provider_id
        WHERE t.provider_id = ? ${filter}
        ORDER BY s.season_number, e.episode_number IS NULL, e.episode_number, e.provider_id
      `)
      .all(...params) as unknown as EpisodeDownloadRow[];
  };

  const getSeriesProgress = (seriesId: string): SeriesDownloadProgress | null => {
    const rows = getEpisodeDownloadRows(seriesId);

    if (!rows.length) return null;

    const series = emptyProgress();
    const seasons = new Map<number, EpisodeDownloadProgress>();
    let activeEpisode: SeriesDownloadProgress["activeEpisode"] = null;

    for (const row of rows) {
      if (row.season === null) continue;

      const progress = seasons.get(row.season) ?? emptyProgress();
      seasons.set(row.season, progress);

      if (row.itemId === null) continue;

      const status = episodeStatus(row);
      progress.total++;
      progress[status]++;
      series.total++;
      series[status]++;

      if (status === "downloading") {
        activeEpisode = {
          season: row.season,
          bytesDownloaded: row.bytesDownloaded ?? 0,
          totalBytes: row.totalBytes,
        };
      }
    }

    return {
      series,
      seasons: Array.from(seasons, ([number, progress]) => ({ number, progress })),
      activeEpisode,
    };
  };

  const enqueueEpisodes = (seriesId: string, season?: number) => {
    database.exec("BEGIN IMMEDIATE");

    try {
      const rows = getEpisodeDownloadRows(seriesId, season);
      let added = 0;

      for (const row of rows) {
        if (row.itemId === null) continue;

        const status = episodeStatus(row);

        if (status !== "notQueued" && status !== "failed" && status !== "cancelled") continue;

        const result = enqueue({ kind: "episode", seriesId, itemId: row.itemId });

        if (typeof result !== "string") added++;
      }

      database.exec("COMMIT");

      return rows.length ? { added } : "media_not_found";
    } catch (error) {
      database.exec("ROLLBACK");
      throw error;
    }
  };

  const claim = () =>
    database
      .prepare(`
        UPDATE iptv_downloads SET status = 'downloading'
        WHERE rowid = (SELECT rowid FROM iptv_downloads WHERE status = 'queued' ORDER BY rowid LIMIT 1)
        RETURNING ${COLUMNS}
      `)
      .get() as unknown as DownloadRow | undefined;

  const updateProgress = (id: string, downloaded: number, total: number | null) => {
    database
      .prepare("UPDATE iptv_downloads SET bytes_downloaded = ?, total_bytes = ? WHERE id = ?")
      .run(downloaded, total, id);
  };

  const finish = (
    id: string,
    status: DownloadResultStatus,
    error: DownloadFailure | null,
    size: number | null
  ) => {
    database.exec("BEGIN IMMEDIATE");

    try {
      database
        .prepare(`
          UPDATE iptv_downloads
          SET status = ?, error = ?, bytes_downloaded = COALESCE(?, bytes_downloaded),
            total_bytes = CASE WHEN ? = 'cancelled' THEN NULL ELSE COALESCE(?, total_bytes) END
          WHERE id = ?
        `)
        .run(status, error, size, status, size, id);

      database
        .prepare(`
          INSERT INTO iptv_download_results (download_id, status, finished_at, error)
          VALUES (?, ?, ?, ?)
          ON CONFLICT (download_id) DO UPDATE SET
            status = excluded.status, finished_at = excluded.finished_at, error = excluded.error
        `)
        .run(id, status, new Date().toISOString(), error);

      database.exec("COMMIT");
    } catch (error) {
      database.exec("ROLLBACK");
      throw error;
    }
  };

  const complete = (id: string, size: number) => finish(id, "completed", null, size);

  const fail = (id: string, error: DownloadFailure) => finish(id, "failed", error, null);

  const cancel = (id: string) => finish(id, "cancelled", null, 0);

  return {
    get,
    getById,
    countActive,
    getOverview,
    listSeason,
    getCompleted,
    enqueue,
    getSeriesProgress,
    enqueueEpisodes,
    claim,
    requeue,
    updateProgress,
    complete,
    fail,
    cancel,
  };
};
