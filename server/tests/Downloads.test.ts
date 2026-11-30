import assert from "node:assert/strict";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test } from "node:test";
import { setTimeout } from "node:timers/promises";
import express from "express";
import { pino } from "pino";

import type {
  DownloadJob,
  DownloadStatus,
  DownloadsOverview,
  SeriesDownloadProgress,
} from "../src/Definitions/Downloads.js";

import { createDownloadQueue } from "../src/Actions/DownloadQueue.js";
import { createDownloadsRouter } from "../src/Routes/Downloads.js";
import { createDownloadStore } from "../src/Services/DownloadStore.js";
import { saveIptvCatalog } from "../src/Services/IptvCatalog.js";
import { createHttpLogger } from "../src/Utils/Logger.js";

interface LogEntry {
  level: number;
  jobId?: string;
  event?: string;
  reason?: string;
  kind?: string;
  bytes?: number;
  durationMs?: number;
  req?: { method: string; path: string };
  res?: { statusCode: number };
  responseTime?: number;
}

test("encola originales y sirve rangos al completar la descarga", { timeout: 10_000 }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "iptv-downloads-"));
  const sourceFile = join(directory, "source.json");
  const database = new DatabaseSync(":memory:");
  const title = { title: "Título", posterUrl: null, metadata: {}, categoryIds: [] };
  const video = "archivo de ejemplo";
  const movieStarted = Promise.withResolvers<void>();
  const releaseMovie = Promise.withResolvers<void>();
  const episodeRetryStarted = Promise.withResolvers<void>();
  const releaseEpisodeRetry = Promise.withResolvers<void>();
  const secondEpisodeStarted = Promise.withResolvers<void>();
  const releaseSecondEpisode = Promise.withResolvers<void>();
  const otherEpisodeRequests: string[] = [];
  const lines: string[] = [];
  const logger = pino(
    {},
    {
      write(line) {
        lines.push(line);
      },
    }
  );
  let movieRequests = 0;
  let episodeRequests = 0;
  let failEpisode = true;

  saveIptvCatalog(database, {
    categories: [],
    movies: [{ ...title, id: "9", extension: "mp4" }],
    series: [
      {
        ...title,
        id: "11",
        seasons: [
          { ...title, number: 0, episodes: [{ ...title, id: "40", number: 1, extension: "mkv" }] },
          {
            ...title,
            number: 1,
            episodes: [
              { ...title, id: "51", number: 2, extension: "mkv" },
              { ...title, id: "52", number: 3, extension: "mkv" },
              { ...title, id: "53", number: 4, extension: null },
            ],
          },
          { ...title, number: 2, episodes: [{ ...title, id: "61", number: 1, extension: "mkv" }] },
          { ...title, number: 3, episodes: [] },
        ],
      },
      {
        ...title,
        id: "12",
        seasons: [{ ...title, number: 1, episodes: [{ ...title, id: "51", number: 1, extension: "mkv" }] }],
      },
    ],
  });

  const queue = createDownloadQueue(database, directory, sourceFile, logger);
  const app = express();

  app.get("/movie/fixture/secret/9.mp4", async (_request, response) => {
    movieRequests++;
    response.type("mp4").set("Content-Length", String(video.length)).write(video.slice(0, 3));
    movieStarted.resolve();
    await releaseMovie.promise;
    response.end(video.slice(3));
  });

  app.get("/series/fixture/secret/51.mkv", async (_request, response) => {
    episodeRequests++;

    if (failEpisode) return response.json({ error: "invalid response" });

    episodeRetryStarted.resolve();
    await releaseEpisodeRetry.promise;

    return response.type("application/octet-stream").send(Buffer.from(video));
  });

  for (const itemId of ["40", "52", "61"]) {
    app.get(`/series/fixture/secret/${itemId}.mkv`, async (_request, response) => {
      otherEpisodeRequests.push(itemId);

      if (itemId === "52") {
        secondEpisodeStarted.resolve();
        await releaseSecondEpisode.promise;
      }

      response.type("application/octet-stream").send(Buffer.from(video));
    });
  }

  app.use(createHttpLogger(logger));
  app.use("/api", createDownloadsRouter(queue, directory));

  app.get("/api/log-error", (_request, response) => {
    response.err = new Error("private-error");
    response.set("Set-Cookie", "session=private-response");
    response.sendStatus(500);
  });

  const server = app.listen(0, "127.0.0.1");
  t.after(async () => {
    releaseMovie.resolve();
    releaseEpisodeRetry.resolve();
    releaseSecondEpisode.resolve();
    await queue.stop();
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
    database.close();
    await rm(directory, { recursive: true, force: true });
  });

  await once(server, "listening");
  const address = server.address();
  assert(address && typeof address !== "string");
  const origin = `http://127.0.0.1:${address.port}`;

  await writeFile(
    sourceFile,
    JSON.stringify({
      type: "credentials",
      url: `${origin}/player_api.php`,
      username: "fixture",
      password: "secret",
    })
  );

  const api = (path: string, options?: RequestInit) =>
    fetch(origin + path, { signal: AbortSignal.timeout(3_000), ...options });
  const moviePath = "/api/downloads/movies/9";
  const seriesPath = "/api/downloads/series/11";
  const seasonPath = `${seriesPath}/seasons/1`;
  const episodePath = `${seriesPath}/episodes/51`;
  const post = { method: "POST" };

  const readOverview = async (): Promise<DownloadsOverview> => {
    const response = await api("/api/downloads");
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("cache-control"), "no-store");

    return (await response.json()) as DownloadsOverview;
  };

  const readProgress = async (path = seriesPath): Promise<SeriesDownloadProgress> => {
    const response = await api(path);
    assert.equal(response.status, 200);

    return (await response.json()) as SeriesDownloadProgress;
  };

  const readJob = async (path: string, status: DownloadStatus, itemId?: string): Promise<DownloadJob> => {
    for (let attempt = 0; attempt < 100; attempt++) {
      const response = await api(path);
      assert.equal(response.status, 200);
      const jobs = (await response.json()) as DownloadJob[];
      const job = jobs.find(
        (value) => value.status === status && (itemId === undefined || value.itemId === itemId)
      );

      if (job) return job;

      await setTimeout(20);
    }

    assert.fail(`No job reached ${status} at ${path}`);
  };

  const movieRequest = await api(`${moviePath}?token=private-query`, {
    ...post,
    headers: { Authorization: "Bearer private-header", Cookie: "session=private-cookie" },
    body: "private-body",
  });
  assert.equal(movieRequest.status, 202);
  const movie = (await movieRequest.json()) as DownloadJob;
  assert.equal(movie.fileUrl, null);

  await movieStarted.promise;
  const duplicate = (await (await api(moviePath, post)).json()) as DownloadJob;
  assert.equal(duplicate.id, movie.id);

  assert.equal((await api(episodePath, post)).status, 202);
  const queued = await readJob(seasonPath, "queued");
  assert.equal(episodeRequests, 0);
  assert.equal((await api(`/api/downloads/${movie.id}/file`)).status, 404);
  assert.equal((await api(`/api/downloads/${movie.id}/file?attachment=1`)).status, 404);

  const initialOverview = await readOverview();
  assert.equal(initialOverview.active?.id, movie.id);
  assert.deepEqual(initialOverview.active?.media, { kind: "movie", title: "Título" });
  assert.deepEqual(
    initialOverview.pending.map(({ id }) => id),
    [queued.id]
  );
  assert.deepEqual(initialOverview.pending[0]?.media, {
    kind: "episode",
    title: "Título",
    seriesId: "11",
    seriesTitle: "Título",
    season: 1,
    seasonTitle: "Título",
    episodeNumber: 2,
  });
  assert.equal(initialOverview.history.length, 0);
  assert.equal(await (await api("/api/downloads/count")).json(), 2);
  assert.doesNotMatch(JSON.stringify(initialOverview), /relativePath|secret/);

  releaseMovie.resolve();

  const finished = await readJob(moviePath, "completed");
  assert.equal(movieRequests, 1);
  assert.equal(finished.bytesDownloaded, video.length);
  assert(finished.fileUrl);
  assert.equal(await readFile(join(directory, "peliculas", "Título [9].mp4"), "utf8"), video);

  const range = await api(finished.fileUrl, { headers: { Range: "bytes=2-5" } });
  assert.equal(range.status, 206);
  assert.equal(range.headers.get("content-range"), `bytes 2-5/${video.length}`);
  assert.equal(range.headers.get("content-disposition"), null);
  assert.equal(await range.text(), video.slice(2, 6));

  const head = await api(finished.fileUrl, { method: "HEAD" });
  assert.equal(head.status, 200);
  assert.equal(head.headers.get("accept-ranges"), "bytes");
  assert.equal(await head.text(), "");

  const attachment = await api(`${finished.fileUrl}?attachment=1`);
  assert.equal(attachment.status, 200);
  const disposition = attachment.headers.get("content-disposition") ?? "";
  assert.match(disposition, /^attachment;/);
  assert.match(disposition, /filename\*=UTF-8''T%C3%ADtulo%20%5B9%5D\.mp4(?:;|$)/);
  assert.equal(await attachment.text(), video);
  assert.equal(movieRequests, 1);

  const failed = await readJob(seasonPath, "failed");
  assert.equal(failed.id, queued.id);
  assert.equal(failed.fileUrl, null);
  const failedResult = (await readOverview()).history.find(({ id }) => id === failed.id)?.result;
  assert.equal(failedResult?.status, "failed");
  assert.equal(failedResult?.error, "download_failed");
  assert(failedResult?.finishedAt);
  failEpisode = false;

  const firstProgress = await readProgress();
  assert.deepEqual(
    firstProgress.seasons.map(({ number }) => number),
    [0, 1, 2, 3]
  );
  assert.deepEqual(firstProgress.series, {
    total: 5,
    notQueued: 3,
    queued: 0,
    downloading: 0,
    completed: 0,
    failed: 1,
    cancelled: 0,
    unavailable: 1,
  });

  const seasonRequest = await api(seasonPath, post);
  assert.equal(seasonRequest.status, 202);
  assert.deepEqual(await seasonRequest.json(), { added: 2 });

  await episodeRetryStarted.promise;
  const retryOverview = await readOverview();
  assert.equal(retryOverview.active?.id, failed.id);
  const retryHistory = retryOverview.history.find(({ id }) => id === failed.id);
  assert.equal(retryHistory?.status, "downloading");
  assert.deepEqual(retryHistory?.result, failedResult);
  assert.equal((await api(episodePath, post)).status, 202);
  releaseEpisodeRetry.resolve();

  await secondEpisodeStarted.promise;
  const episode = await readJob(seasonPath, "completed", "51");
  assert.equal(episode.id, queued.id);
  assert.equal(episodeRequests, 2);
  const episodeResults = (await readOverview()).history.filter(({ id }) => id === failed.id);
  assert.equal(episodeResults.length, 1);
  assert.equal(episodeResults[0]?.result.status, "completed");
  assert.equal(episodeResults[0]?.result.error, null);
  assert.equal(episodeResults[0]?.fileUrl, episode.fileUrl);
  const episodeFile = join(directory, "series", "Título [11]", "Temporada 01", "S01E02 - Título [51].mkv");
  assert.equal(await readFile(episodeFile, "utf8"), video);
  await assert.rejects(readFile(`${episodeFile}.part`), { code: "ENOENT" });

  const seriesRequest = await api(seriesPath, post);
  assert.equal(seriesRequest.status, 202);
  assert.deepEqual(await seriesRequest.json(), { added: 2 });
  const repeated = await api(seriesPath, post);
  assert.equal(repeated.status, 200);
  assert.deepEqual(await repeated.json(), { added: 0 });

  const inProgress = await readProgress();
  assert.equal(inProgress.series.completed, 1);
  assert.equal(inProgress.series.downloading, 1);
  assert.equal(inProgress.series.queued, 2);
  assert.deepEqual(inProgress.activeEpisode, { season: 1, bytesDownloaded: 0, totalBytes: null });
  assert.equal(inProgress.seasons.find(({ number }) => number === 1)?.progress.unavailable, 1);
  assert.equal((await readProgress("/api/downloads/series/12")).series.notQueued, 1);
  assert.deepEqual(
    (await readOverview()).pending.map(({ itemId }) => itemId),
    ["40", "61"]
  );

  const emptySeason = await api(`${seriesPath}/seasons/3`, post);
  assert.equal(emptySeason.status, 200);
  assert.deepEqual(await emptySeason.json(), { added: 0 });
  assert.equal((await api(`${seriesPath}/seasons/99`, post)).status, 404);

  releaseSecondEpisode.resolve();
  await readJob(`${seriesPath}/seasons/2`, "completed", "61");
  assert.deepEqual(otherEpisodeRequests, ["52", "40", "61"]);
  assert.deepEqual((await readProgress()).series, {
    total: 5,
    notQueued: 0,
    queued: 0,
    downloading: 0,
    completed: 4,
    failed: 0,
    cancelled: 0,
    unavailable: 1,
  });
  const episodeJobs = database.prepare("SELECT COUNT(*) AS total FROM iptv_downloads WHERE kind = 'episode'");
  assert.equal(episodeJobs.get()?.total, 4);

  assert.equal((await api("/api/log-error")).status, 500);
  const logs = lines.map((line) => JSON.parse(line) as LogEntry);
  const movieLogs = logs.filter(({ jobId }) => jobId === movie.id);
  assert.deepEqual(
    movieLogs.map(({ event }) => event),
    ["download_started", "download_completed"]
  );
  assert(movieLogs.every(({ kind }) => kind === "movie"));
  assert.equal(movieLogs[1]?.bytes, video.length);
  assert((movieLogs[1]?.durationMs ?? -1) >= 0);

  const moviePosts = logs.filter(({ req }) => req?.method === "POST" && req.path === moviePath);
  assert.equal(moviePosts.length, 2);
  for (const entry of moviePosts) {
    assert.deepEqual(entry.req, { method: "POST", path: moviePath });
    assert.deepEqual(entry.res, { statusCode: 202 });
    assert.equal(entry.level, 30);
    assert.equal(typeof entry.responseTime, "number");
  }

  const episodeFailure = logs.find(({ jobId, event }) => jobId === episode.id && event === "download_failed");
  assert.equal(episodeFailure?.reason, "download_failed");
  assert.equal(episodeFailure?.level, 50);
  assert.equal(logs.find(({ req }) => req?.path === "/api/log-error")?.level, 50);
  assert.doesNotMatch(lines.join("\n"), /private-|\/fixture\/secret\//);
});

test("cancela y vuelve a descargar trabajos", { timeout: 10_000 }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "iptv-cancel-"));
  const sourceFile = join(directory, "source.json");
  const database = new DatabaseSync(":memory:");
  const video = "archivo de ejemplo";
  const connectionClosed = Promise.withResolvers<void>();
  const requests: string[] = [];

  saveIptvCatalog(database, {
    categories: [],
    movies: ["1", "2", "3", "4"].map((id) => ({
      id,
      title: `Movie ${id}`,
      posterUrl: null,
      metadata: {},
      categoryIds: [],
      extension: "mp4",
    })),
    series: [],
  });

  const queue = createDownloadQueue(database, directory, sourceFile, pino({ enabled: false }));
  const app = express();
  app.get("/movie/fixture/secret/:id.mp4", ({ params: { id } }, response) => {
    const firstRequest = !requests.includes(id);
    requests.push(id);
    response.type("mp4").set("Content-Length", String(video.length));

    if (id === "1" && firstRequest) {
      response.on("close", () => connectionClosed.resolve());
      response.write(video.slice(0, 3));
      return;
    }

    response.end(video);
  });
  app.use("/api", createDownloadsRouter(queue, directory));

  const server = app.listen(0, "127.0.0.1");
  t.after(async () => {
    await queue.stop();
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
    database.close();
    await rm(directory, { recursive: true, force: true });
  });

  await once(server, "listening");
  const address = server.address();
  assert(address && typeof address !== "string");
  const origin = `http://127.0.0.1:${address.port}`;
  await writeFile(
    sourceFile,
    JSON.stringify({
      type: "credentials",
      url: `${origin}/player_api.php`,
      username: "fixture",
      password: "secret",
    })
  );

  const api = (path: string, method = "GET") =>
    fetch(`${origin}/api/downloads${path}`, { method, signal: AbortSignal.timeout(3_000) });
  const enqueue = async (id: string) => {
    const response = await api(`/movies/${id}`, "POST");
    assert.equal(response.status, 202);

    return (await response.json()) as DownloadJob;
  };
  const cancel = async (job: DownloadJob) => {
    const response = await api(`/${job.id}/cancel`, "POST");
    assert.equal(response.status, 200);

    return (await response.json()) as DownloadJob;
  };
  const overview = async (): Promise<DownloadsOverview> => {
    const response = await api("");
    assert.equal(response.status, 200);

    return (await response.json()) as DownloadsOverview;
  };
  const waitFor = async (ready: () => Promise<boolean>) => {
    for (let attempt = 0; attempt < 100; attempt++) {
      if (await ready()) return;

      await setTimeout(20);
    }

    assert.fail("Download state did not settle");
  };
  const completed = async (id: string) =>
    (await overview()).history.some(({ itemId, status }) => itemId === id && status === "completed");

  const active = await enqueue("1");
  const pending = await enqueue("2");
  const next = await enqueue("3");
  const last = await enqueue("4");
  const partialPath = join(directory, "peliculas", "Movie 1 [1].mp4.part");
  await waitFor(async () => (await readFile(partialPath, "utf8").catch(() => "")) === video.slice(0, 3));

  assert.equal((await overview()).active?.id, active.id);
  assert.equal((await cancel(pending)).status, "cancelled");
  assert.deepEqual(
    (await overview()).pending.map(({ id }) => id),
    [next.id, last.id]
  );
  assert.deepEqual(requests, ["1"]);

  const cancelled = await cancel(active);
  assert.equal(cancelled.status, "cancelled");
  assert.equal(cancelled.bytesDownloaded, 0);
  assert.equal(cancelled.fileUrl, null);
  await connectionClosed.promise;
  await assert.rejects(readFile(partialPath), { code: "ENOENT" });
  await assert.rejects(readFile(join(directory, "peliculas", "Movie 1 [1].mp4")), { code: "ENOENT" });
  assert.equal((await api(`/${active.id}/file`)).status, 404);

  const firstResult = (await overview()).history.find(({ id }) => id === active.id)?.result;
  assert.equal(firstResult?.status, "cancelled");
  assert(firstResult?.finishedAt);
  assert.equal((await cancel(active)).status, "cancelled");
  assert.deepEqual((await overview()).history.find(({ id }) => id === active.id)?.result, firstResult);
  assert.equal((await api("/invalid/cancel", "POST")).status, 404);

  await waitFor(() => completed("4"));
  assert.deepEqual(requests, ["1", "3", "4"]);
  const alreadyCompleted = await cancel(last);
  assert.equal(alreadyCompleted.status, "completed");
  assert.equal(await (await api(`/${last.id}/file`)).text(), video);

  assert.equal((await enqueue("1")).id, active.id);
  assert.equal((await enqueue("2")).id, pending.id);
  await waitFor(() => completed("2"));

  const history = (await overview()).history;
  assert.equal(history.length, 4);
  assert.equal(history.find(({ id }) => id === active.id)?.result.status, "completed");
  assert.equal(history.find(({ id }) => id === pending.id)?.result.status, "completed");
  assert.equal(await (await api(`/${active.id}/file`)).text(), video);
});

test("migra descargas anteriores y conserva la cancelación durante un reinicio", () => {
  const database = new DatabaseSync(":memory:");

  try {
    database.exec(`
      CREATE TABLE iptv_downloads (
        id TEXT PRIMARY KEY NOT NULL,
        kind TEXT NOT NULL CHECK (kind IN ('movie', 'episode')),
        series_id TEXT NOT NULL,
        item_id TEXT NOT NULL,
        relative_path TEXT NOT NULL,
        extension TEXT NOT NULL,
        status TEXT NOT NULL CHECK (status IN ('queued', 'downloading', 'completed', 'failed')),
        bytes_downloaded INTEGER NOT NULL DEFAULT 0,
        total_bytes INTEGER,
        error TEXT,
        UNIQUE (kind, series_id, item_id)
      ) STRICT;

      CREATE TABLE iptv_download_results (
        download_id TEXT PRIMARY KEY NOT NULL REFERENCES iptv_downloads (id),
        status TEXT NOT NULL CHECK (status IN ('completed', 'failed')),
        finished_at TEXT,
        error TEXT
      ) STRICT;

      INSERT INTO iptv_downloads (rowid, id, kind, series_id, item_id, relative_path, extension, status, error)
      VALUES
        (12, 'legacy-complete', 'movie', '', '8', 'peliculas/8.mp4', 'mp4', 'completed', NULL),
        (14, 'legacy-failure', 'movie', '', '9', 'peliculas/9.mp4', 'mp4', 'failed', 'source_unavailable'),
        (20, 'legacy-queued', 'movie', '', '10', 'peliculas/10.mp4', 'mp4', 'queued', NULL);

      INSERT INTO iptv_download_results (download_id, status, finished_at)
      VALUES ('legacy-complete', 'completed', '2000-01-01T12:00:00.000Z');
    `);

    const store = createDownloadStore(database);
    const result = { status: "failed", finishedAt: null, error: "source_unavailable" };
    const migrated = store.getOverview();
    assert.deepEqual(migrated.history.find(({ id }) => id === "legacy-failure")?.result, result);
    assert.equal(migrated.history[0]?.result.finishedAt, "2000-01-01T12:00:00.000Z");
    assert.equal(store.getCompleted("legacy-complete")?.relativePath, "peliculas/8.mp4");
    assert.deepEqual(database.prepare("PRAGMA foreign_key_check").all(), []);

    store.enqueue({ kind: "movie", itemId: "9" });
    assert.equal(store.claim()?.id, "legacy-failure");

    const reopened = createDownloadStore(database);
    const overview = reopened.getOverview();
    assert.equal(overview.active, null);
    assert.deepEqual(
      overview.pending.map(({ id }) => id),
      ["legacy-failure", "legacy-queued"]
    );
    const retry = overview.history.find(({ id }) => id === "legacy-failure");
    assert.equal(retry?.status, "queued");
    assert.deepEqual(retry?.result, result);

    reopened.cancel("legacy-failure");
    const restarted = createDownloadStore(database);
    const final = restarted.getOverview();
    assert.deepEqual(
      final.pending.map(({ id }) => id),
      ["legacy-queued"]
    );
    assert.equal(final.history.length, 2);
    assert.equal(final.history[0]?.id, "legacy-failure");
    assert.equal(final.history[0]?.result.status, "cancelled");
    assert(final.history[0]?.result.finishedAt);

    restarted.enqueue({ kind: "movie", itemId: "9" });
    const redownload = restarted.getOverview().history[0];
    assert.equal(redownload?.status, "queued");
    assert.deepEqual(redownload?.result, final.history[0]?.result);
  } finally {
    database.close();
  }
});
