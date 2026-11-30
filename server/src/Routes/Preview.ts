import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { Router } from "express";

import type { ErrorRequestHandler, Response } from "express";
import type { DownloadTarget } from "../Definitions/Downloads.js";

import { createPreviews, PREVIEW_SEGMENT_SECONDS, PreviewError } from "../Actions/Preview.js";

const PREVIEW_ID = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/;
const SESSION_PATH = "/previews/:id";
const PLAYLIST_TYPE = "application/vnd.apple.mpegurl";

const catalogId = (value: string) => {
  if (!/^[1-9]\d*$/.test(value)) throw new PreviewError(404, "preview_format_unavailable");

  return value;
};

const number = (value: unknown) => {
  if (typeof value !== "string" || !/^\d+$/.test(value) || !Number.isSafeInteger(Number(value))) {
    throw new PreviewError(400, "preview_invalid_track");
  }

  return Number(value);
};

const optionalNumber = (value: unknown) => (value === undefined ? null : number(value));

const requestSignal = (response: Response) => {
  const controller = new AbortController();

  response.once("close", () => {
    if (!response.writableFinished) controller.abort();
  });

  return controller.signal;
};

const playlist = (duration: number, path: (index: number) => string) => {
  const segments = Array.from({ length: Math.ceil(duration / PREVIEW_SEGMENT_SECONDS) }, (_, index) => {
    const seconds = Math.min(PREVIEW_SEGMENT_SECONDS, duration - index * PREVIEW_SEGMENT_SECONDS);

    return `#EXTINF:${seconds.toFixed(3)},\n${path(index)}`;
  });

  return [
    "#EXTM3U",
    "#EXT-X-VERSION:3",
    `#EXT-X-TARGETDURATION:${PREVIEW_SEGMENT_SECONDS}`,
    "#EXT-X-PLAYLIST-TYPE:VOD",
    ...segments,
    "#EXT-X-ENDLIST",
    "",
  ].join("\n");
};

export const createPreviewRouter = (previews: ReturnType<typeof createPreviews>) => {
  const router = Router();

  const get = (id: string) => {
    if (!PREVIEW_ID.test(id)) throw new PreviewError(404, "preview_expired");

    return previews.get(id);
  };

  const start = async (target: DownloadTarget, response: Response) => {
    response.status(201).json(await previews.open(target, requestSignal(response)));
  };

  router.use("/previews", (_request, response, next) => {
    response.set("Cache-Control", "no-store");
    next();
  });

  router.post("/previews/movies/:movieId", ({ params: { movieId } }, response) =>
    start({ kind: "movie", itemId: catalogId(movieId) }, response)
  );

  router.post(
    "/previews/series/:seriesId/episodes/:episodeId",
    ({ params: { seriesId, episodeId } }, response) =>
      start({ kind: "episode", seriesId: catalogId(seriesId), itemId: catalogId(episodeId) }, response)
  );

  router.delete(SESSION_PATH, ({ params: { id } }, response) => {
    previews.close(id);
    response.status(204).end();
  });

  router.head(`${SESSION_PATH}/original.mp4`, ({ params: { id } }, response) => {
    const session = get(id);

    if (!session.directMp4) throw new PreviewError(415, "preview_format_unavailable");

    response
      .type("video/mp4")
      .set({ "Accept-Ranges": "bytes", "Content-Length": String(session.bytes) })
      .end();
  });

  router.get(`${SESSION_PATH}/original.mp4`, async (request, response) => {
    const session = get(request.params.id);

    const signal = requestSignal(response);

    await previews.original(session, request.get("Range"), signal, async (upstream, transferSignal) => {
      response.status(upstream.status).type("video/mp4").set("Accept-Ranges", "bytes");

      if (upstream.status === 416) {
        const range = upstream.headers.get("content-range") ?? `bytes */${session.bytes}`;

        response.set("Content-Range", range).end();
        return;
      }

      for (const header of ["content-length", "content-range"]) {
        const value = upstream.headers.get(header);

        if (value) response.set(header, value);
      }

      if (!upstream.body) {
        response.end();
        return;
      }

      await pipeline(Readable.fromWeb(upstream.body), response, { signal: transferSignal });
    });
  });

  router.get(`${SESSION_PATH}/watch.m3u8`, ({ params: { id }, query }, response) => {
    const session = get(id);
    const tracks = previews.selection(session, optionalNumber(query.audio), optionalNumber(query.bitmap));
    const text = tracks.bitmapId === null ? previews.textTracks(session) : [];
    const parameters = new URLSearchParams();

    if (tracks.audioId !== null) parameters.set("audio", String(tracks.audioId));
    if (tracks.bitmapId !== null) parameters.set("bitmap", String(tracks.bitmapId));

    const renditions = text.map(
      (track) =>
        `#EXT-X-MEDIA:TYPE=SUBTITLES,GROUP-ID="captions",NAME="Track ${track.id}",DEFAULT=NO,AUTOSELECT=NO,` +
        `URI="captions/${track.id}/index.m3u8"`
    );
    const subtitles = text.length ? ',SUBTITLES="captions"' : "";

    response
      .type(PLAYLIST_TYPE)
      .send(
        [
          "#EXTM3U",
          "#EXT-X-VERSION:3",
          "#EXT-X-INDEPENDENT-SEGMENTS",
          ...renditions,
          `#EXT-X-STREAM-INF:BANDWIDTH=14000000${subtitles}`,
          `video.m3u8?${parameters}`,
          "",
        ].join("\n")
      );
  });

  router.get(`${SESSION_PATH}/video.m3u8`, ({ params: { id }, query }, response) => {
    const session = get(id);
    const tracks = previews.selection(session, optionalNumber(query.audio), optionalNumber(query.bitmap));
    const parameters = new URLSearchParams();

    if (tracks.audioId !== null) parameters.set("audio", String(tracks.audioId));
    if (tracks.bitmapId !== null) parameters.set("bitmap", String(tracks.bitmapId));

    const segments = playlist(previews.duration(session), (index) => `video/${index}.ts?${parameters}`);

    response.type(PLAYLIST_TYPE).send(segments);
  });

  router.get(`${SESSION_PATH}/video/:index.ts`, async ({ params: { id, index }, query }, response) => {
    const session = get(id);
    const tracks = previews.selection(session, optionalNumber(query.audio), optionalNumber(query.bitmap));
    const video = await previews.segment(session, number(index), tracks, requestSignal(response));

    response.type("video/mp2t").send(video);
  });

  router.get(`${SESSION_PATH}/captions/:track/index.m3u8`, ({ params: { id, track } }, response) => {
    const session = get(id);
    const trackId = number(track);

    if (!previews.textTracks(session).some((item) => item.id === trackId)) {
      throw new PreviewError(422, "preview_invalid_track");
    }

    response.type(PLAYLIST_TYPE).send(playlist(previews.duration(session), (index) => `${index}.vtt`));
  });

  router.get(
    `${SESSION_PATH}/captions/:track/:index.vtt`,
    async ({ params: { id, track, index } }, response) => {
      const text = await previews.segment(get(id), number(index), number(track), requestSignal(response));

      response.type("text/vtt").send(text);
    }
  );

  const handleError: ErrorRequestHandler = (error: unknown, _request, response, next) => {
    if (response.destroyed) return;
    if (response.headersSent) return next(error);

    if (error instanceof PreviewError) {
      response.status(error.status).json({ error: error.code });
    } else {
      response.status(502).json({ error: "preview_source_unavailable" });
    }
  };

  router.use("/previews", handleError);

  return router;
};
