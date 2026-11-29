import { rm } from "node:fs/promises";
import { join } from "node:path";
import { setImmediate } from "node:timers/promises";

import type { DatabaseSync } from "node:sqlite";
import type { Logger } from "pino";
import type { DownloadTarget } from "../Definitions/Downloads.js";

import { downloadXtreamFile, getDownloadedSize } from "../Integrations/XtreamDownload.js";
import { createDownloadStore, toDownloadJob } from "../Services/DownloadStore.js";
import { readXtreamSource } from "../Services/IptvSource.js";

interface ActiveDownload {
  id: string;
  controller: AbortController;
  finished: Promise<void>;
  publishing: boolean;
}

export const createDownloadQueue = (
  database: DatabaseSync,
  directory: string,
  sourceFile: string | undefined,
  logger: Logger
) => {
  const store = createDownloadStore(database);
  const controller = new AbortController();
  const { signal } = controller;
  let worker: Promise<void> | undefined;
  let active: ActiveDownload | undefined;

  const drain = async () => {
    while (!signal.aborted) {
      const row = store.claim();

      if (!row) return;

      let finishTransfer!: () => void;
      const finished = new Promise<void>((resolve) => {
        finishTransfer = resolve;
      });
      const transfer: ActiveDownload = {
        id: row.id,
        controller: new AbortController(),
        finished,
        publishing: false,
      };
      active = transfer;

      const transferSignal = AbortSignal.any([signal, transfer.controller.signal]);
      const job = { jobId: row.id, kind: row.kind, itemId: row.itemId };
      const path = join(directory, row.relativePath);

      try {
        await rm(`${path}.part`, { force: true });

        const existingSize = await getDownloadedSize(path);

        if (existingSize !== null) {
          store.complete(row.id, existingSize);
          logger.info({ ...job, event: "download_recovered", bytes: existingSize }, "Archivo recuperado");
          continue;
        }

        transferSignal.throwIfAborted();
        const source = await readXtreamSource(sourceFile).catch(() => null);
        transferSignal.throwIfAborted();

        if (!source) {
          store.fail(row.id, "source_unavailable");
          logger.error(
            { ...job, event: "download_failed", reason: "source_unavailable" },
            "Descarga fallida"
          );
          continue;
        }

        const startedAt = performance.now();
        logger.info({ ...job, event: "download_started" }, "Descarga iniciada");

        const size = await downloadXtreamFile({
          source,
          kind: row.kind,
          itemId: row.itemId,
          extension: row.extension,
          path,
          signal: transferSignal,
          onProgress: (downloaded, total) => store.updateProgress(row.id, downloaded, total),
          onPublish: () => {
            transfer.publishing = true;
          },
        });

        store.complete(row.id, size);
        logger.info(
          {
            ...job,
            event: "download_completed",
            bytes: size,
            durationMs: Math.round(performance.now() - startedAt),
          },
          "Descarga completada"
        );
      } catch {
        if (transfer.controller.signal.aborted) {
          try {
            await rm(`${path}.part`, { force: true });
          } catch {
            store.fail(row.id, "download_failed");
            logger.error({ ...job, event: "download_cancel_failed" }, "No se pudo limpiar la descarga");
            continue;
          }

          store.cancel(row.id);
          logger.info({ ...job, event: "download_cancelled" }, "Descarga cancelada");
        } else if (signal.aborted) {
          store.requeue(row.id);
          logger.warn(
            { ...job, event: "download_requeued", reason: "server_shutdown" },
            "Descarga interrumpida y devuelta a la cola"
          );
        } else {
          store.fail(row.id, "download_failed");
          logger.error({ ...job, event: "download_failed", reason: "download_failed" }, "Descarga fallida");
        }
      } finally {
        active = undefined;
        finishTransfer();
      }
    }
  };

  const wake = () => {
    if (worker || signal.aborted) return;

    worker = setImmediate()
      .then(drain)
      .catch(() => {
        logger.error({ event: "download_queue_failed" }, "No se pudo procesar la cola de descargas IPTV");
      })
      .finally(() => {
        worker = undefined;
      });
  };

  const enqueue = (target: DownloadTarget) => {
    if (signal.aborted) return "downloads_stopped";

    const row = store.enqueue(target);

    if (typeof row === "string") return row;

    wake();

    return toDownloadJob(row);
  };

  const enqueueEpisodes = (seriesId: string, season?: number) => {
    if (signal.aborted) return "downloads_stopped";

    const result = store.enqueueEpisodes(seriesId, season);

    if (typeof result !== "string") wake();

    return result;
  };

  const cancel = async (id: string) => {
    const transfer = active;

    if (transfer?.id === id) {
      // A verified file that is being published retains its result.
      if (!transfer.publishing) transfer.controller.abort();

      await transfer.finished;
    } else if (store.getById(id)?.status === "queued") {
      store.cancel(id);
      logger.info({ jobId: id, event: "download_cancelled" }, "Descarga cancelada");
    }

    const row = store.getById(id);

    return row ? toDownloadJob(row) : null;
  };

  const stop = async () => {
    controller.abort();
    await worker;
  };

  wake();

  return {
    get: store.get,
    countActive: store.countActive,
    getOverview: store.getOverview,
    listSeason: store.listSeason,
    getCompleted: store.getCompleted,
    getSeriesProgress: store.getSeriesProgress,
    enqueue,
    enqueueEpisodes,
    cancel,
    stop,
  };
};
