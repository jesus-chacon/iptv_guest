import { randomUUID } from "node:crypto";

import type { DatabaseSync } from "node:sqlite";
import type { DownloadTarget } from "../Definitions/Downloads.js";
import type { PreviewSession } from "../Definitions/Preview.js";
import type { PreviewFormat, PreviewMedia } from "../Integrations/PreviewMedia.js";

import { publicMediaTracks } from "../Integrations/CastMedia.js";
import { readMp4TrackNames } from "../Integrations/Mp4TrackNames.js";
import {
  inspectPreviewMedia,
  previewSubtitleSegment,
  previewVideoSegment,
} from "../Integrations/PreviewMedia.js";
import { hasXtreamMediaBody, xtreamMediaUrl } from "../Integrations/XtreamMedia.js";
import { createCatalogReader } from "../Services/CatalogRead.js";
import { readXtreamSource } from "../Services/IptvSource.js";

export const PREVIEW_SEGMENT_SECONDS = 6;
const MAX_PREVIEWS = 16;
const MAX_SEGMENT_WORKERS = 4;
const SESSION_IDLE_MS = 30 * 60_000;
const RANGE_HEADER = /^bytes=(?:\d+-\d*|-\d+)$/;
const MEDIA_RANGE = /^bytes \d+-\d+\/\d+$/;
const UNSATISFIED_RANGE = /^bytes \*\/\d+$/;

interface Session {
  url: URL;
  format: PreviewFormat;
  media: PreviewMedia;
  bytes: number;
  directMp4: boolean;
  controller: AbortController;
  accessedAt: number;
  activeReads: number;
  queue: Promise<void>;
}

interface Selection {
  audioId: number | null;
  bitmapId: number | null;
}

export class PreviewError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string
  ) {
    super(code);
  }
}

const requestMedia = async (url: URL, range: string | undefined, signal: AbortSignal) => {
  const timeout = new AbortController();
  const timer = setTimeout(() => timeout.abort(), 15_000);
  const headers = new Headers({ "accept-encoding": "identity" });

  if (range) headers.set("range", range);

  try {
    return await fetch(url, { headers, signal: AbortSignal.any([signal, timeout.signal]) });
  } catch {
    throw new PreviewError(502, "preview_source_unavailable");
  } finally {
    clearTimeout(timer);
  }
};

const checkSeekable = async (url: URL, signal: AbortSignal) => {
  const response = await requestMedia(url, "bytes=0-0", signal);
  const range = /^bytes 0-0\/(\d+)$/.exec(response.headers.get("content-range") ?? "");
  const bytes = Number(range?.[1]);

  const media = hasXtreamMediaBody(response);

  await response.body?.cancel();

  if (!response.ok) throw new PreviewError(502, "preview_source_unavailable");
  if (response.status !== 206 || !media || !Number.isSafeInteger(bytes) || bytes < 1) {
    throw new PreviewError(422, "preview_seek_unavailable");
  }

  const last = bytes - 1;
  const tail = await requestMedia(url, `bytes=${last}-${last}`, signal);
  const seekable =
    tail.status === 206 && tail.headers.get("content-range") === `bytes ${last}-${last}/${bytes}`;

  await tail.body?.cancel();

  if (!seekable) throw new PreviewError(422, "preview_seek_unavailable");

  return bytes;
};

const processingError = (error: unknown, fallback: string) =>
  (error as NodeJS.ErrnoException)?.code === "ENOENT"
    ? new PreviewError(503, "preview_tools_unavailable")
    : new PreviewError(502, fallback);

const previewMp4TrackNames = (url: URL, bytes: number, signal: AbortSignal) => {
  const readSignal = AbortSignal.any([signal, AbortSignal.timeout(10_000)]);

  return readMp4TrackNames(
    bytes,
    async (position, length) => {
      const end = position + length - 1;
      const response = await requestMedia(url, `bytes=${position}-${end}`, readSignal);
      const encoding = response.headers.get("content-encoding");
      const validRange = response.headers.get("content-range") === `bytes ${position}-${end}/${bytes}`;

      if (response.status !== 206 || !validRange || (encoding && encoding !== "identity") || !response.body) {
        await response.body?.cancel();
        return Buffer.alloc(0);
      }

      const reader = response.body.getReader();
      const buffer = Buffer.alloc(length);
      let offset = 0;

      try {
        while (offset < length) {
          const { done, value } = await reader.read();

          if (done || value.length > length - offset) return Buffer.alloc(0);

          buffer.set(value, offset);
          offset += value.length;
        }

        return buffer;
      } finally {
        await reader.cancel().catch(() => {});
      }
    },
    readSignal
  );
};

export const createPreviews = (database: DatabaseSync, sourceFile: string | undefined) => {
  const catalog = createCatalogReader(database);
  const shutdown = new AbortController();
  const sessions = new Map<string, Session>();
  let opening = 0;
  let workers = 0;

  const close = (id: string) => {
    sessions.get(id)?.controller.abort();
    sessions.delete(id);
  };

  const get = (id: string) => {
    const session = sessions.get(id);

    if (session && session.activeReads === 0 && Date.now() - session.accessedAt >= SESSION_IDLE_MS) close(id);
    if (!session || session.controller.signal.aborted) throw new PreviewError(404, "preview_expired");

    session.accessedAt = Date.now();

    return session;
  };

  const open = async (target: DownloadTarget, requestSignal: AbortSignal): Promise<PreviewSession> => {
    for (const [id, session] of sessions) {
      if (session.activeReads === 0 && Date.now() - session.accessedAt >= SESSION_IDLE_MS) close(id);
    }

    if (sessions.size + opening >= MAX_PREVIEWS) throw new PreviewError(503, "preview_busy");

    const format = catalog.getMediaExtension(target);

    if (format !== "mp4" && format !== "mkv") throw new PreviewError(415, "preview_format_unavailable");

    const signal = AbortSignal.any([requestSignal, shutdown.signal]);
    opening++;

    try {
      const source = await readXtreamSource(sourceFile).catch(() => {
        throw new PreviewError(502, "preview_source_unavailable");
      });
      const url = xtreamMediaUrl(source, target.kind, target.itemId, format);
      const bytes = await checkSeekable(url, signal);
      const media = await inspectPreviewMedia(url, format, signal, () =>
        previewMp4TrackNames(url, bytes, signal)
      ).catch((error: unknown) => {
        throw processingError(error, "preview_probe_failed");
      });

      signal.throwIfAborted();

      if (media.duration <= 0 || media.duration > 86_400) {
        throw new PreviewError(422, "preview_seek_unavailable");
      }

      const id = randomUUID();
      const directMp4 =
        media.isMp4 &&
        media.singleVideo &&
        media.copyVideo &&
        (media.audio.length === 0 || (media.audio.length === 1 && media.audio[0].canCopy)) &&
        media.subtitles.every((track) => track.mode !== "text");

      sessions.set(id, {
        url,
        format,
        media,
        bytes,
        directMp4,
        controller: new AbortController(),
        accessedAt: Date.now(),
        activeReads: 0,
        queue: Promise.resolve(),
      });

      return {
        id,
        directMp4,
        ...publicMediaTracks(media),
      };
    } finally {
      opening--;
    }
  };

  const selection = (session: Session, audioId: number | null, bitmapId: number | null): Selection => {
    const { audio, subtitles } = session.media;

    if (audioId !== null && !audio.some((track) => track.id === audioId)) {
      throw new PreviewError(422, "preview_invalid_track");
    }
    if (bitmapId !== null && !subtitles.some((track) => track.id === bitmapId && track.mode === "bitmap")) {
      throw new PreviewError(422, "preview_invalid_track");
    }

    return {
      audioId: audioId ?? audio.find((track) => track.isDefault)?.id ?? audio[0]?.id ?? null,
      bitmapId,
    };
  };

  const duration = (session: Session) => Math.ceil(session.media.duration * 1000) / 1000;
  const textTracks = (session: Session) => session.media.subtitles.filter((track) => track.mode === "text");

  const segment = async (
    session: Session,
    index: number,
    tracks: Selection | number,
    requestSignal: AbortSignal
  ) => {
    const start = index * PREVIEW_SEGMENT_SECONDS;
    const seconds = Math.min(PREVIEW_SEGMENT_SECONDS, duration(session) - start);

    if (seconds <= 0) throw new PreviewError(404, "preview_segment_unavailable");
    if (typeof tracks === "number" && !textTracks(session).some((track) => track.id === tracks)) {
      throw new PreviewError(422, "preview_invalid_track");
    }

    const signal = AbortSignal.any([requestSignal, session.controller.signal]);
    const read = session.queue.then(async () => {
      signal.throwIfAborted();

      if (workers >= MAX_SEGMENT_WORKERS) throw new PreviewError(503, "preview_busy");

      workers++;

      try {
        const options = { url: session.url, format: session.format, start, duration: seconds, signal };

        if (typeof tracks === "number") return await previewSubtitleSegment(options, tracks);

        const video = await previewVideoSegment(options, session.media, tracks.audioId, tracks.bitmapId);

        if (video.length === 0) throw new Error("Empty video segment");

        return video;
      } catch (error) {
        throw processingError(error, "preview_segment_unavailable");
      } finally {
        workers--;
      }
    });

    session.queue = read.then(
      () => {},
      () => {}
    );
    session.activeReads++;

    try {
      return await read;
    } finally {
      session.activeReads--;
      session.accessedAt = Date.now();
    }
  };

  const original = async (
    session: Session,
    range: string | undefined,
    requestSignal: AbortSignal,
    send: (response: Response, signal: AbortSignal) => Promise<void>
  ) => {
    if (!session.directMp4) throw new PreviewError(415, "preview_format_unavailable");
    if (range && !RANGE_HEADER.test(range)) throw new PreviewError(416, "preview_seek_unavailable");

    const signal = AbortSignal.any([requestSignal, session.controller.signal]);
    session.activeReads++;

    try {
      const response = await requestMedia(session.url, range, signal);
      const contentRange = response.headers.get("content-range") ?? "";
      const encoding = response.headers.get("content-encoding");

      if (range && response.status === 416 && UNSATISFIED_RANGE.test(contentRange)) {
        await response.body?.cancel();
        await send(response, signal);
        return;
      }

      const validRange = range
        ? response.status === 206 && MEDIA_RANGE.test(contentRange)
        : response.status === 200;

      if (!validRange || !hasXtreamMediaBody(response) || (encoding && encoding !== "identity")) {
        await response.body?.cancel();

        if (response.ok && !validRange) throw new PreviewError(422, "preview_seek_unavailable");

        throw new PreviewError(502, "preview_source_unavailable");
      }

      await send(response, signal);
    } finally {
      session.activeReads--;
      session.accessedAt = Date.now();
    }
  };

  const stop = () => {
    shutdown.abort();

    for (const id of sessions.keys()) close(id);
  };

  return { open, get, close, duration, textTracks, selection, segment, original, stop };
};
