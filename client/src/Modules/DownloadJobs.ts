import { computed, ref, watch } from "vue";

import type { ComputedRef } from "vue";
import type {
  BatchDownloadSubmission,
  DownloadHistoryItem,
  DownloadJob,
  DownloadsOverview,
  DownloadSubmission,
  SeriesDownloadProgress,
} from "../Definitions/Downloads";

import { useCatalogRequest } from "./CatalogRequest";
import { CatalogRequestError, requestDownload } from "../Services/Catalog";

const POLL_INTERVAL_MS = 2_000;

const useDownloadStatus = <T>(scope: ComputedRef<string | null>, isActive: (value: T) => boolean) => {
  const { data, state, retry } = useCatalogRequest<T>(scope, true);
  const hasActiveJobs = computed(() => data.value !== null && isActive(data.value));
  const statusUnavailable = computed(() => state.value === "error" || state.value === "notFound");

  watch(
    scope,
    () => {
      data.value = null;
    },
    { flush: "sync" }
  );

  watch([scope, state, hasActiveJobs], ([path, status, active], _previous, onCleanup) => {
    if (!path || status === "loading" || (!active && status !== "error")) return;

    const timer = setTimeout(retry, POLL_INTERVAL_MS);
    onCleanup(() => clearTimeout(timer));
  });

  return { data, state, retry, statusUnavailable };
};

export const useDownloadsOverview = () => {
  const overview = useDownloadStatus<DownloadsOverview>(
    computed(() => "/api/downloads"),
    () => true
  );
  const submissions = ref<Partial<Record<string, BatchDownloadSubmission>>>({});
  const cancellations = ref<Partial<Record<string, BatchDownloadSubmission>>>({});
  const cancellationFeedback = ref<"cancelled" | "alreadyCompleted" | null>(null);

  const retryJob = async ({ id, itemId, media, status }: DownloadHistoryItem) => {
    if ((status !== "failed" && status !== "cancelled") || submissions.value[id] === "requesting") return;

    const path =
      media.kind === "movie"
        ? `/api/downloads/movies/${itemId}`
        : `/api/downloads/series/${media.seriesId}/episodes/${itemId}`;
    submissions.value[id] = "requesting";
    delete cancellations.value[id];

    try {
      const job = await requestDownload(path);
      const snapshot = overview.data.value;

      if (snapshot && (job.status === "queued" || job.status === "downloading")) {
        overview.data.value = {
          ...snapshot,
          history: snapshot.history.map((entry) =>
            entry.id === id && entry.status === status ? { ...entry, ...job } : entry
          ),
        };
      }

      delete submissions.value[id];
    } catch {
      submissions.value[id] = "request_failed";
    } finally {
      overview.retry();
    }
  };

  const cancelJob = async (id: string) => {
    if (cancellations.value[id] === "requesting") return;

    cancellations.value[id] = "requesting";
    cancellationFeedback.value = null;

    try {
      const job = await requestDownload(`/api/downloads/${id}/cancel`);
      const snapshot = overview.data.value;

      if (snapshot) {
        overview.data.value = {
          ...snapshot,
          active: snapshot.active?.id === id ? null : snapshot.active,
          pending: snapshot.pending.filter((item) => item.id !== id),
        };
      }

      cancellationFeedback.value = job.status === "completed" ? "alreadyCompleted" : "cancelled";
      delete cancellations.value[id];
    } catch {
      cancellations.value[id] = "request_failed";
    } finally {
      overview.retry();
    }
  };

  return { ...overview, submissions, retryJob, cancellations, cancellationFeedback, cancelJob };
};

export const useDownloadCount = (enabled: ComputedRef<boolean>) =>
  useDownloadStatus<number>(
    computed(() => (enabled.value ? "/api/downloads/count" : null)),
    () => true
  ).data;

export const useDownloadJobs = (scope: ComputedRef<string | null>) => {
  const { data, retry, statusUnavailable } = useDownloadStatus<DownloadJob[]>(scope, (rows) =>
    rows.some((job) => job.status === "queued" || job.status === "downloading")
  );
  const submissions = ref<Partial<Record<string, DownloadSubmission>>>({});
  const jobs = computed(() => new Map<string, DownloadJob>(data.value?.map((job) => [job.itemId, job])));
  let scopeRevision = 0;

  const enqueue = async (itemId: string, path: string) => {
    if (!scope.value || submissions.value[itemId] === "requesting") return;

    const revision = scopeRevision;
    submissions.value[itemId] = "requesting";

    try {
      const job = await requestDownload(path);

      if (revision !== scopeRevision) return;

      data.value = [...(data.value ?? []).filter((value) => value.itemId !== itemId), job];
      delete submissions.value[itemId];
      retry();
    } catch (error) {
      if (revision !== scopeRevision) return;

      submissions.value[itemId] =
        error instanceof CatalogRequestError && error.status === 422
          ? "format_unavailable"
          : "request_failed";
      retry();
    }
  };

  watch(
    scope,
    () => {
      scopeRevision++;
      submissions.value = {};
    },
    { flush: "sync" }
  );

  return { jobs, submissions, statusUnavailable, enqueue, refresh: retry };
};

export const useSeriesDownloads = (scope: ComputedRef<string | null>) => {
  const { data, retry, statusUnavailable } = useDownloadStatus<SeriesDownloadProgress>(
    scope,
    ({ series }) => series.queued + series.downloading > 0
  );
  const submissions = ref<Partial<Record<"series" | number, BatchDownloadSubmission>>>({});
  let scopeRevision = 0;

  const enqueue = async (season?: number) => {
    const base = scope.value;
    const key = season ?? "series";

    if (!base || submissions.value[key] === "requesting") return;

    const revision = scopeRevision;
    const path = season === undefined ? base : `${base}/seasons/${season}`;
    submissions.value[key] = "requesting";

    try {
      await requestDownload<unknown>(path);

      if (revision === scopeRevision) delete submissions.value[key];
    } catch {
      if (revision === scopeRevision) submissions.value[key] = "request_failed";
    } finally {
      if (revision === scopeRevision) retry();
    }
  };

  watch(
    scope,
    () => {
      scopeRevision++;
      submissions.value = {};
    },
    { flush: "sync" }
  );

  return { progress: data, submissions, statusUnavailable, enqueue, refresh: retry };
};
