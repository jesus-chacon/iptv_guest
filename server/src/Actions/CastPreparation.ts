import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, rename, rm, stat, writeFile } from "node:fs/promises";
import { extname, join } from "node:path";

import type { Logger } from "pino";
import type { createDownloadQueue } from "./DownloadQueue.js";
import type { CastFailure, CastPreparation, CastTracks } from "../Definitions/Cast.js";

import {
  castInputArguments,
  castVideoArguments,
  inspectCastMedia,
  publicMediaTracks,
  runCastFfmpeg,
} from "../Integrations/CastMedia.js";

type Media = Awaited<ReturnType<typeof inspectCastMedia>>;
type Ready = Extract<CastPreparation, { status: "ready" }>;
type Pending = Extract<CastPreparation, { status: "preparing" }>;

interface CachedVariant {
  original: boolean;
  playback: Ready;
}

const MAX_PENDING = 8;
const MAX_RECENT = 64;
const VIDEO_FILE = "video.mp4";
const MANIFEST_FILE = "ready.json";
const CACHE_VERSION = 1;

export class CastRequestError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string
  ) {
    super(code);
  }
}

const errorCode = (error: unknown) => (error as NodeJS.ErrnoException | undefined)?.code;
const toolMissing = (error: unknown) =>
  errorCode(error) === "ENOENT" && (error as NodeJS.ErrnoException).syscall?.startsWith("spawn ");

const remember = <T>(recent: Map<string, T>, key: string, value: T) => {
  recent.set(key, value);

  if (recent.size > MAX_RECENT) {
    const oldest = recent.keys().next();

    if (!oldest.done) recent.delete(oldest.value);
  }
};

export const createCastPreparation = (
  downloads: Pick<ReturnType<typeof createDownloadQueue>, "getCompleted">,
  directory: string,
  cache: string,
  logger: Logger
) => {
  const controller = new AbortController();
  const { signal } = controller;
  const probes = new Map<string, Promise<Media>>();
  const pending = new Map<string, Pending>();
  const failures = new Map<string, CastFailure>();
  let worker = Promise.resolve();

  const locate = (id: string) => {
    const source = downloads.getCompleted(id);

    if (!source) throw new CastRequestError(404, "cast_download_unavailable");

    const extension = extname(source.relativePath).slice(1).toLowerCase();

    if (extension !== "mp4" && extension !== "mkv") {
      throw new CastRequestError(415, "cast_format_unavailable");
    }

    return { path: join(directory, source.relativePath), relativePath: source.relativePath, extension };
  };

  const inspect = async (id: string) => {
    const source = locate(id);
    const file = await stat(source.path).catch(() => null);

    if (!file?.isFile()) throw new CastRequestError(404, "cast_download_unavailable");

    const revision = [id, file.size, file.mtimeMs, file.ctimeMs].join(":");
    let probe = probes.get(revision);

    if (!probe) {
      probe = inspectCastMedia(source.path, source.extension, signal).catch((error: unknown) => {
        probes.delete(revision);

        if (toolMissing(error)) throw new CastRequestError(503, "cast_tools_unavailable");

        logger.warn({ downloadId: id, event: "cast_probe_failed" }, "No se pudo leer el vídeo");
        throw new CastRequestError(422, "cast_probe_failed");
      });
      remember(probes, revision, probe);
    }

    return { source, revision, media: await probe };
  };

  const tracks = async (id: string): Promise<CastTracks> => {
    const { media } = await inspect(id);

    return publicMediaTracks(media);
  };

  const readVariant = async (id: string, key: string): Promise<CachedVariant | null> => {
    try {
      return JSON.parse(await readFile(join(cache, id, key, MANIFEST_FILE), "utf8")) as CachedVariant;
    } catch (error) {
      if (errorCode(error) === "ENOENT") return null;

      throw error;
    }
  };

  const materialize = async (
    id: string,
    source: string,
    media: Media,
    audio: Media["audio"][number] | undefined,
    bitmapId: number | null,
    original: boolean,
    job: Pending
  ) => {
    const root = join(cache, id);
    const variant = join(root, job.key);
    const url = `/api/downloads/${id}/cast/${job.key}`;
    const textTracks = bitmapId === null ? media.subtitles.filter((track) => track.mode === "text") : [];
    const subtitles = textTracks.map(({ id, title, language, isDefault }) => ({
      id,
      title,
      language,
      isDefault,
      url: `${url}/${id}.vtt`,
    }));

    await mkdir(root, { recursive: true });
    const temporary = await mkdtemp(join(root, ".preparing-"));

    try {
      if (!original) {
        const output = join(temporary, VIDEO_FILE);
        const args = castVideoArguments(media, source, output, audio?.id ?? null, bitmapId);

        await runCastFfmpeg(args, signal, (seconds) => {
          if (media.duration > 0) {
            const percent = Math.floor((100 * seconds) / media.duration);

            job.percent = Math.max(job.percent ?? 0, Math.min(99, percent));
          }
        });
      }

      for (const track of subtitles) {
        await runCastFfmpeg(
          [
            ...castInputArguments(source, media.extension),
            "-map",
            `0:${track.id}`,
            "-c:s",
            "webvtt",
            join(temporary, `${track.id}.vtt`),
          ],
          signal
        );
      }

      const manifest: CachedVariant = {
        original,
        playback: { status: "ready", videoUrl: `${url}/${VIDEO_FILE}`, subtitles },
      };

      await writeFile(join(temporary, MANIFEST_FILE), JSON.stringify(manifest));
      await rename(temporary, variant);
    } finally {
      await rm(temporary, { recursive: true, force: true });
    }
  };

  const prepare = async (
    id: string,
    audioId: number | null,
    bitmapId: number | null,
    preferOriginal = false
  ): Promise<CastPreparation> => {
    const { source, media, revision } = await inspect(id);
    const audio =
      audioId === null
        ? (media.audio.find((track) => track.isDefault) ?? media.audio[0])
        : media.audio.find((track) => track.id === audioId);

    if (audioId !== null && !audio) throw new CastRequestError(422, "cast_invalid_track");
    const bitmap = media.subtitles.find((track) => track.id === bitmapId && track.mode === "bitmap");

    if (bitmapId !== null && !bitmap) {
      throw new CastRequestError(422, "cast_invalid_track");
    }

    const canUseOriginal =
      media.isMp4 &&
      media.singleVideo &&
      media.audio.length <= 1 &&
      bitmapId === null &&
      (!audio || audio.canCopy);
    const castOriginal = canUseOriginal && media.copyVideo;
    const original = castOriginal || (canUseOriginal && preferOriginal);
    const selection = [CACHE_VERSION, revision, audio?.id ?? null, bitmapId];

    if (original && !castOriginal) selection.push("original");

    const key = createHash("sha256").update(JSON.stringify(selection)).digest("hex");
    const entry = `${id}/${key}`;
    const ready = await readVariant(id, key);

    if (ready) return ready.playback;

    const existing = pending.get(entry);

    if (existing) return existing;
    if (signal.aborted || pending.size >= MAX_PENDING) throw new CastRequestError(503, "cast_busy");

    const job: Pending = { status: "preparing", key, percent: null };

    failures.delete(entry);
    pending.set(entry, job);
    worker = worker
      .then(() => {
        signal.throwIfAborted();

        return materialize(id, source.path, media, audio, bitmapId, original, job);
      })
      .catch((error: unknown) => {
        remember(failures, entry, toolMissing(error) ? "cast_tools_unavailable" : "cast_prepare_failed");
        logger.warn({ downloadId: id, event: "cast_prepare_failed" }, "Falló la preparación del vídeo");
      })
      .finally(() => {
        pending.delete(entry);
      });

    return job;
  };

  const status = async (id: string, key: string): Promise<CastPreparation> => {
    locate(id);

    const entry = `${id}/${key}`;
    const active = pending.get(entry);

    if (active) return active;

    const ready = await readVariant(id, key);

    if (ready) return ready.playback;

    const error = failures.get(entry);

    if (error) return { status: "failed", error };

    throw new CastRequestError(404, "cast_preparation_unavailable");
  };

  const asset = async (id: string, key: string, trackId: number | null) => {
    const source = locate(id);
    const ready = await readVariant(id, key);

    if (!ready || (trackId !== null && !ready.playback.subtitles.some((track) => track.id === trackId))) {
      throw new CastRequestError(404, "cast_preparation_unavailable");
    }

    return trackId === null && ready.original
      ? { path: source.relativePath, root: directory }
      : { path: trackId === null ? VIDEO_FILE : `${trackId}.vtt`, root: join(cache, id, key) };
  };

  const stop = async () => {
    controller.abort();
    await worker;
  };

  return { tracks, prepare, status, asset, stop };
};
