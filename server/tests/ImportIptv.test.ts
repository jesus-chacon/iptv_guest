import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { setImmediate } from "node:timers/promises";

import { type IptvImportProgress, importIptvCatalog } from "../src/Actions/ImportIptvCatalog.js";
import { createCatalogReader } from "../src/Services/CatalogRead.js";

test("importa y actualiza el catálogo completo y lo conserva ante fallos", async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "iptv-guest-"));
  const sourcePath = join(directory, "source.json");
  const databasePath = join(directory, "catalog.sqlite");
  const series = Array.from({ length: 6 }, (_, index) => ({
    series_id: index + 1,
    name: index === 0 ? "" : `Serie ${index}`,
  }));

  t.after(() => rm(directory, { recursive: true, force: true }));

  await writeFile(
    sourcePath,
    JSON.stringify({
      type: "credentials",
      url: "https://xtream.example/player_api.php",
      username: "test",
      password: "fixture-password",
    })
  );

  let movieTitle = "Película de ejemplo";
  let seriesFailure: "http" | "empty" | "invalidEpisodes" | undefined;
  let inFlight = 0;
  let maxInFlight = 0;

  t.mock.method(globalThis, "fetch", async (input: URL) => {
    const action = input.searchParams.get("action");

    assert.equal(input.pathname, "/player_api.php");
    assert.equal(input.searchParams.get("password"), "fixture-password");

    switch (action) {
      case "get_vod_categories":
        return Response.json([{ category_id: "7", category_name: "Películas" }]);
      case "get_series_categories":
        return Response.json([{ category_id: 7, category_name: "Series" }]);
      case "get_vod_streams":
        return Response.json({
          0: { stream_id: 9, name: movieTitle, category_ids: [7], container_extension: "mp4" },
          1: { stream_id: 10, name: "  ", title: null, category_ids: [7], container_extension: "mp4" },
        });
      case "get_series":
        return Response.json(series);
      case "get_series_info": {
        const id = input.searchParams.get("series_id");

        inFlight++;
        maxInFlight = Math.max(maxInFlight, inFlight);
        await setImmediate();
        inFlight--;

        if (id === "2") {
          if (seriesFailure === "http") return new Response(null, { status: 503 });
          if (seriesFailure === "empty") return Response.json({});
          if (seriesFailure === "invalidEpisodes") {
            return Response.json({ info: { name: "Serie 2" }, episodes: false });
          }

          return Response.json({ episodes: [{ id: 51, season: "2", episode_num: 2 }] });
        }

        if (id === "1") {
          return Response.json({
            info: { name: "Serie recuperada desde el detalle" },
            seasons: [{ season_number: "3", name: "Temporada 3" }],
            episodes: { 0: [{ id: "51", episode_num: "1", title: "Especial" }] },
          });
        }

        if (id === "3") {
          return Response.json({
            info: { name: "Serie con temporada sin streams" },
            seasons: [{ season_number: 1, episode_count: 6 }],
          });
        }

        if (id === "4") return Response.json({ info: { name: "Serie sin episodios" }, episodes: null });

        return Response.json({ episodes: [] });
      }
      default:
        assert.fail(`Unexpected action: ${action}`);
    }
  });

  const totals = { movies: 2, series: 6, seasons: 4, episodes: 2 };
  const progress: IptvImportProgress[] = [];

  assert.deepEqual(
    await importIptvCatalog(sourcePath, databasePath, (update) => progress.push(update)),
    totals
  );
  assert.equal(maxInFlight, 4);
  assert.deepEqual(progress, [
    ...Array.from({ length: totals.series + 1 }, (_, completed) => ({
      stage: "series",
      completed,
      total: totals.series,
    })),
    { stage: "saving" },
  ]);

  const database = new DatabaseSync(databasePath);

  try {
    const getMovieTitle = database.prepare("SELECT title FROM iptv_movies WHERE provider_id = ?");
    const getSeriesTitle = database.prepare("SELECT title FROM iptv_series WHERE provider_id = ?");

    assert.equal(getMovieTitle.get("10")?.title, "Película sin título (10)");
    assert.equal(getSeriesTitle.get("1")?.title, "Serie recuperada desde el detalle");
    assert.equal(getSeriesTitle.get("3")?.title, "Serie con temporada sin streams");
    assert.equal(getSeriesTitle.get("4")?.title, "Serie sin episodios");

    const catalog = createCatalogReader(database);
    const page = catalog.getPage({
      kind: "movies",
      search: "PELICULA DE EJEMPLO",
      category: "7",
      sort: "az",
      page: 1,
    });

    assert.equal(page.total, 1);
    assert.equal(page.items[0]?.id, "9");
    assert.equal(page.categories[0]?.count, 2);
    assert.deepEqual(
      catalog.getDetail("series", "1")?.seasons.map(({ number }) => number),
      [0, 3]
    );
    assert.equal(catalog.getEpisodes("1", 0)?.[0]?.title, "Especial");
    assert.deepEqual(catalog.getEpisodes("1", 3), []);

    movieTitle = "Título actualizado";

    assert.deepEqual(await importIptvCatalog(sourcePath, databasePath), totals);
    assert.equal(database.prepare("SELECT COUNT(*) AS total FROM iptv_categories").get()?.total, 2);
    assert.equal(database.prepare("SELECT COUNT(*) AS total FROM iptv_movies").get()?.total, 2);
    assert.equal(database.prepare("SELECT COUNT(*) AS total FROM iptv_seasons").get()?.total, 4);
    assert.equal(database.prepare("SELECT COUNT(*) AS total FROM iptv_episodes").get()?.total, 2);
    assert.equal(getMovieTitle.get("9")?.title, movieTitle);

    movieTitle = "Un catálogo que no llega a confirmarse";
    seriesFailure = "http";

    await assert.rejects(importIptvCatalog(sourcePath, databasePath), /HTTP 503.*serie 2/);
    assert.equal(getMovieTitle.get("9")?.title, "Título actualizado");

    seriesFailure = "empty";

    await assert.rejects(importIptvCatalog(sourcePath, databasePath), /serie 2.*undefined/);
    assert.equal(getMovieTitle.get("9")?.title, "Título actualizado");

    seriesFailure = "invalidEpisodes";

    await assert.rejects(importIptvCatalog(sourcePath, databasePath), /serie 2.*boolean/);
    assert.equal(getMovieTitle.get("9")?.title, "Título actualizado");

    seriesFailure = undefined;

    database.exec(`
      CREATE TRIGGER reject_episode_update BEFORE UPDATE ON iptv_episodes
      BEGIN
        SELECT RAISE(ABORT, 'fixture: fallo de escritura');
      END
    `);

    await assert.rejects(importIptvCatalog(sourcePath, databasePath), /fixture: fallo de escritura/);
    assert.equal(getMovieTitle.get("9")?.title, "Título actualizado");
  } finally {
    database.close();
  }
});
