import type { DatabaseSync } from "node:sqlite";
import type { IptvCatalog } from "../Definitions/IptvCatalog.js";

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS iptv_categories (
    kind TEXT NOT NULL CHECK (kind IN ('movie', 'series')),
    provider_id TEXT NOT NULL,
    name TEXT NOT NULL,
    parent_provider_id TEXT,
    PRIMARY KEY (kind, provider_id)
  ) STRICT;

  CREATE TABLE IF NOT EXISTS iptv_movies (
    provider_id TEXT PRIMARY KEY NOT NULL,
    title TEXT NOT NULL,
    category_ids TEXT NOT NULL,
    poster_url TEXT,
    extension TEXT,
    metadata TEXT NOT NULL
  ) STRICT;

  CREATE TABLE IF NOT EXISTS iptv_series (
    provider_id TEXT PRIMARY KEY NOT NULL,
    title TEXT NOT NULL,
    category_ids TEXT NOT NULL,
    poster_url TEXT,
    metadata TEXT NOT NULL
  ) STRICT;

  CREATE TABLE IF NOT EXISTS iptv_seasons (
    series_id TEXT NOT NULL REFERENCES iptv_series (provider_id),
    season_number INTEGER NOT NULL,
    title TEXT,
    poster_url TEXT,
    metadata TEXT NOT NULL,
    PRIMARY KEY (series_id, season_number)
  ) STRICT;

  CREATE TABLE IF NOT EXISTS iptv_episodes (
    series_id TEXT NOT NULL,
    provider_id TEXT NOT NULL,
    season_number INTEGER NOT NULL,
    episode_number INTEGER,
    title TEXT,
    poster_url TEXT,
    extension TEXT,
    metadata TEXT NOT NULL,
    PRIMARY KEY (series_id, provider_id),
    FOREIGN KEY (series_id, season_number) REFERENCES iptv_seasons (series_id, season_number)
  ) STRICT;
`;

export const saveIptvCatalog = (database: DatabaseSync, catalog: IptvCatalog): void => {
  database.exec("BEGIN IMMEDIATE");

  try {
    database.exec(SCHEMA);

    const upsertCategory = database.prepare(`
      INSERT INTO iptv_categories (kind, provider_id, name, parent_provider_id)
      VALUES (?, ?, ?, ?)
      ON CONFLICT (kind, provider_id) DO UPDATE SET
        name = excluded.name, parent_provider_id = excluded.parent_provider_id
    `);
    const upsertMovie = database.prepare(`
      INSERT INTO iptv_movies (provider_id, title, category_ids, poster_url, extension, metadata)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT (provider_id) DO UPDATE SET
        title = excluded.title, category_ids = excluded.category_ids, poster_url = excluded.poster_url,
        extension = excluded.extension, metadata = excluded.metadata
    `);
    const upsertSeries = database.prepare(`
      INSERT INTO iptv_series (provider_id, title, category_ids, poster_url, metadata)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (provider_id) DO UPDATE SET
        title = excluded.title, category_ids = excluded.category_ids, poster_url = excluded.poster_url,
        metadata = excluded.metadata
    `);
    const upsertSeason = database.prepare(`
      INSERT INTO iptv_seasons (series_id, season_number, title, poster_url, metadata)
      VALUES (?, ?, ?, ?, ?)
      ON CONFLICT (series_id, season_number) DO UPDATE SET
        title = excluded.title, poster_url = excluded.poster_url, metadata = excluded.metadata
    `);
    const upsertEpisode = database.prepare(`
      INSERT INTO iptv_episodes (
        series_id, provider_id, season_number, episode_number, title, poster_url, extension, metadata
      )
      VALUES (?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT (series_id, provider_id) DO UPDATE SET
        season_number = excluded.season_number, episode_number = excluded.episode_number,
        title = excluded.title, poster_url = excluded.poster_url, extension = excluded.extension,
        metadata = excluded.metadata
    `);

    for (const category of catalog.categories) {
      upsertCategory.run(category.kind, category.id, category.name, category.parentId);
    }

    for (const movie of catalog.movies) {
      upsertMovie.run(
        movie.id,
        movie.title,
        JSON.stringify(movie.categoryIds),
        movie.posterUrl,
        movie.extension,
        JSON.stringify(movie.metadata)
      );
    }

    for (const series of catalog.series) {
      upsertSeries.run(
        series.id,
        series.title,
        JSON.stringify(series.categoryIds),
        series.posterUrl,
        JSON.stringify(series.metadata)
      );

      for (const season of series.seasons) {
        upsertSeason.run(
          series.id,
          season.number,
          season.title,
          season.posterUrl,
          JSON.stringify(season.metadata)
        );

        for (const episode of season.episodes) {
          upsertEpisode.run(
            series.id,
            episode.id,
            season.number,
            episode.number,
            episode.title,
            episode.posterUrl,
            episode.extension,
            JSON.stringify(episode.metadata)
          );
        }
      }
    }

    database.exec("COMMIT");
  } catch (error) {
    if (database.isTransaction) {
      database.exec("ROLLBACK");
    }

    throw error;
  }
};
