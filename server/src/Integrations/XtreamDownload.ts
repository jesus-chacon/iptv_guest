import { createWriteStream } from "node:fs";
import { mkdir, rename, rm, stat } from "node:fs/promises";
import { dirname } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";

import type { XtreamSource } from "../Definitions/IptvCatalog.js";

const IDLE_TIMEOUT_MS = 30_000;
const PROGRESS_INTERVAL_MS = 1_000;

interface TransferOptions {
  source: XtreamSource;
  kind: "movie" | "episode";
  itemId: string;
  extension: string;
  path: string;
  signal: AbortSignal;
  onProgress: (downloaded: number, total: number | null) => void;
  onPublish: () => void;
}

export const downloadXtreamFile = async ({
  source,
  kind,
  itemId,
  extension,
  path,
  signal,
  onProgress,
  onPublish,
}: TransferOptions): Promise<number> => {
  const directory = kind === "movie" ? "movie" : "series";
  const username = encodeURIComponent(source.username);
  const password = encodeURIComponent(source.password);
  const url = new URL(`${directory}/${username}/${password}/${itemId}.${extension}`, source.url);
  const partialPath = `${path}.part`;
  const idle = new AbortController();
  const timeout = setTimeout(() => idle.abort(), IDLE_TIMEOUT_MS);
  const transferSignal = AbortSignal.any([signal, idle.signal]);

  try {
    await mkdir(dirname(path), { recursive: true });

    const response = await fetch(url, {
      headers: { "accept-encoding": "identity" },
      signal: transferSignal,
    });
    const contentType = response.headers.get("content-type") ?? "";

    if (
      response.status !== 200 ||
      !response.body ||
      /^(text\/|application\/(?:json\b|xml\b))|mpegurl/i.test(contentType)
    ) {
      await response.body?.cancel();
      throw new Error("Xtream did not return a media file.");
    }

    const encoding = response.headers.get("content-encoding")?.toLowerCase();
    const length = Number(response.headers.get("content-length"));
    const total =
      (!encoding || encoding === "identity") && Number.isSafeInteger(length) && length > 0 ? length : null;
    let downloaded = 0;
    let reportedAt = Date.now();

    timeout.refresh();
    onProgress(0, total);

    const countBytes = new Transform({
      transform(chunk: Buffer, _encoding, done) {
        downloaded += chunk.length;
        timeout.refresh();

        const now = Date.now();

        if (now - reportedAt >= PROGRESS_INTERVAL_MS) {
          try {
            onProgress(downloaded, total);
          } catch (error) {
            done(error as Error);
            return;
          }

          reportedAt = now;
        }

        done(null, chunk);
      },
    });

    await pipeline(
      Readable.fromWeb(response.body),
      countBytes,
      createWriteStream(partialPath, { mode: 0o600 }),
      { signal: transferSignal }
    );

    transferSignal.throwIfAborted();

    if (!downloaded || (total !== null && downloaded !== total)) {
      throw new Error("Xtream returned an incomplete media file.");
    }

    onPublish();
    await rename(partialPath, path);

    return downloaded;
  } finally {
    clearTimeout(timeout);
    idle.abort();
    await rm(partialPath, { force: true });
  }
};

export const getDownloadedSize = async (path: string): Promise<number | null> => {
  try {
    const file = await stat(path);

    return file.isFile() && file.size > 0 ? file.size : null;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;

    throw error;
  }
};
