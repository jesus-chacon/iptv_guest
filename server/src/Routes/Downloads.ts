import { Router } from "express";
import { basename } from "node:path";

import type { Response } from "express";
import type { createDownloadQueue } from "../Actions/DownloadQueue.js";
import type { DownloadTarget } from "../Definitions/Downloads.js";

import { toDownloadJob } from "../Services/DownloadStore.js";

const isId = (value: string) => /^[1-9]\d*$/.test(value);
const DOWNLOAD_ID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;

const readSeason = (value: string) => {
  const number = Number(value);

  return /^\d+$/.test(value) && Number.isSafeInteger(number) ? number : null;
};

export const createDownloadsRouter = (queue: ReturnType<typeof createDownloadQueue>, directory: string) => {
  const router = Router();

  const enqueue = (target: DownloadTarget, response: Response) => {
    const result = queue.enqueue(target);

    if (result === "media_not_found") return response.status(404).json({ error: result });
    if (result === "format_unavailable") return response.status(422).json({ error: result });
    if (result === "downloads_stopped") return response.status(503).json({ error: result });

    return response.status(result.status === "completed" ? 200 : 202).json(result);
  };

  const enqueueEpisodes = (response: Response, seriesId: string, season?: number) => {
    const result = queue.enqueueEpisodes(seriesId, season);

    if (result === "media_not_found") {
      const error = season === undefined ? "media_not_found" : "season_not_found";

      return response.status(404).json({ error });
    }

    if (result === "downloads_stopped") return response.status(503).json({ error: result });

    return response.status(result.added > 0 ? 202 : 200).json(result);
  };

  router.get("/downloads", (_request, response) =>
    response.set("Cache-Control", "no-store").json(queue.getOverview())
  );

  router.get("/downloads/count", (_request, response) =>
    response.set("Cache-Control", "no-store").json(queue.countActive())
  );

  router.get("/downloads/movies/:id", ({ params: { id } }, response) => {
    if (!isId(id)) return response.status(404).json({ error: "media_not_found" });

    const job = queue.get({ kind: "movie", itemId: id });

    return response.set("Cache-Control", "no-store").json(job ? [toDownloadJob(job)] : []);
  });

  router.post("/downloads/movies/:id", ({ params: { id } }, response) => {
    if (!isId(id)) return response.status(404).json({ error: "media_not_found" });

    return enqueue({ kind: "movie", itemId: id }, response);
  });

  router.get("/downloads/series/:id", ({ params: { id } }, response) => {
    const progress = isId(id) ? queue.getSeriesProgress(id) : null;

    if (!progress) return response.status(404).json({ error: "media_not_found" });

    return response.set("Cache-Control", "no-store").json(progress);
  });

  router.post("/downloads/series/:id", ({ params: { id } }, response) => {
    if (!isId(id)) return response.status(404).json({ error: "media_not_found" });

    return enqueueEpisodes(response, id);
  });

  router.get("/downloads/series/:id/seasons/:season", ({ params: { id, season } }, response) => {
    const number = readSeason(season);

    if (!isId(id) || number === null) {
      return response.status(404).json({ error: "season_not_found" });
    }

    return response.set("Cache-Control", "no-store").json(queue.listSeason(id, number).map(toDownloadJob));
  });

  router.post("/downloads/series/:id/seasons/:season", ({ params: { id, season } }, response) => {
    const number = readSeason(season);

    if (!isId(id) || number === null) {
      return response.status(404).json({ error: "season_not_found" });
    }

    return enqueueEpisodes(response, id, number);
  });

  router.post("/downloads/series/:seriesId/episodes/:id", ({ params: { seriesId, id } }, response) => {
    if (!isId(seriesId) || !isId(id)) return response.status(404).json({ error: "media_not_found" });

    return enqueue({ kind: "episode", seriesId, itemId: id }, response);
  });

  router.post("/downloads/:id/cancel", async ({ params: { id } }, response) => {
    const job = DOWNLOAD_ID.test(id) ? await queue.cancel(id) : null;

    if (!job) return response.status(404).json({ error: "download_not_found" });
    if (job.status !== "cancelled" && job.status !== "completed") {
      return response.status(409).json({ error: "download_not_cancelled" });
    }

    return response.json(job);
  });

  router.get("/downloads/:id/file", ({ params: { id }, query }, response) => {
    const file = DOWNLOAD_ID.test(id) ? queue.getCompleted(id) : undefined;

    if (!file) return response.status(404).end();

    const options = { root: directory, acceptRanges: true, dotfiles: "deny" } as const;

    if (query.attachment === "1") {
      return response.download(file.relativePath, basename(file.relativePath), options);
    }

    response.sendFile(file.relativePath, options);
  });

  return router;
};
