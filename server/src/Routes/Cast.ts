import { Router } from "express";

import type { ErrorRequestHandler } from "express";
import type { createCastPreparation } from "../Actions/CastPreparation.js";
import type { CastPreparation } from "../Definitions/Cast.js";

import { CastRequestError } from "../Actions/CastPreparation.js";

const DOWNLOAD_ID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const VARIANT_KEY = /^[0-9a-f]{64}$/;
const TRACK_ID = /^(0|[1-9]\d*)$/;
const ASSET_PATH = "/downloads/:id/cast/:key/:file";

const readTrack = (value: unknown) => {
  if (value === undefined) return null;
  if (typeof value === "string" && TRACK_ID.test(value) && Number.isSafeInteger(Number(value))) {
    return Number(value);
  }

  throw new CastRequestError(422, "cast_invalid_track");
};

const validateDownload = (id: string, key?: string) => {
  if (!DOWNLOAD_ID.test(id) || (key !== undefined && !VARIANT_KEY.test(key))) {
    throw new CastRequestError(404, "cast_download_unavailable");
  }
};

export const createCastRouter = (cast: ReturnType<typeof createCastPreparation>, mediaOrigin?: string) => {
  const router = Router();

  const playbackUrl = (path: string) => (mediaOrigin ? new URL(path, mediaOrigin).href : path);

  const addPlaybackOrigin = (result: CastPreparation): CastPreparation =>
    result.status === "ready"
      ? {
          ...result,
          videoUrl: playbackUrl(result.videoUrl),
          subtitles: result.subtitles.map((track) => ({ ...track, url: playbackUrl(track.url) })),
        }
      : result;

  router.get("/downloads/:id/cast", async ({ params: { id } }, response) => {
    validateDownload(id);
    response.set("Cache-Control", "no-store").json(await cast.tracks(id));
  });

  router.post("/downloads/:id/cast", async ({ params: { id }, query }, response) => {
    validateDownload(id);

    const browser = query.target === "browser";
    const result = await cast.prepare(
      id,
      readTrack(query.audio),
      readTrack(query.bitmap),
      browser && query.original === "1"
    );

    response
      .set("Cache-Control", "no-store")
      .status(result.status === "preparing" ? 202 : 200)
      .json(browser ? result : addPlaybackOrigin(result));
  });

  router.get("/downloads/:id/cast/:key", async ({ params: { id, key }, query }, response) => {
    validateDownload(id, key);

    const result = await cast.status(id, key);

    response
      .set("Cache-Control", "no-store")
      .json(query.target === "browser" ? result : addPlaybackOrigin(result));
  });

  router.all(ASSET_PATH, async ({ method, params: { id, key, file } }, response, next) => {
    validateDownload(id, key);

    if (method !== "OPTIONS" && method !== "GET" && method !== "HEAD") return next();

    const video = file === "video.mp4";
    const trackId = video ? null : readTrack(/^([0-9]+)\.vtt$/.exec(file)?.[1]);

    if (!video && trackId === null) throw new CastRequestError(404, "cast_download_unavailable");

    response.set({
      "Access-Control-Allow-Origin": "https://www.gstatic.com",
      "Access-Control-Allow-Headers": "Content-Type, Accept-Encoding, Range",
      "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
      "Access-Control-Expose-Headers": "Accept-Ranges, Content-Range",
    });

    if (method === "OPTIONS") return response.status(204).end();

    const { path, root } = await cast.asset(id, key, trackId);

    response.type(trackId === null ? "video/mp4" : "text/vtt");
    response.sendFile(path, { root, acceptRanges: true, dotfiles: "deny" });
  });

  const handleError: ErrorRequestHandler = (error: unknown, _request, response, next) => {
    if (!(error instanceof CastRequestError)) return next(error);

    response.set("Cache-Control", "no-store").status(error.status).json({ error: error.code });
  };

  router.use(handleError);

  return router;
};
