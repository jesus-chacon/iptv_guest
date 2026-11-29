export type DownloadTarget =
  | { kind: "movie"; itemId: string }
  | { kind: "episode"; seriesId: string; itemId: string };

export type DownloadResultStatus = "completed" | "failed" | "cancelled";
export type DownloadStatus = "queued" | "downloading" | DownloadResultStatus;
export type DownloadFailure = "source_unavailable" | "download_failed";

export interface DownloadJob {
  id: string;
  itemId: string;
  status: DownloadStatus;
  bytesDownloaded: number;
  totalBytes: number | null;
  error: DownloadFailure | null;
  fileUrl: string | null;
  extension: string;
}

export type DownloadMedia =
  | { kind: "movie"; title: string | null }
  | {
      kind: "episode";
      title: string | null;
      seriesId: string;
      seriesTitle: string | null;
      season: number | null;
      seasonTitle: string | null;
      episodeNumber: number | null;
    };

export interface DownloadQueueItem extends DownloadJob {
  media: DownloadMedia;
}

export interface DownloadHistoryItem extends DownloadQueueItem {
  result: {
    status: DownloadResultStatus;
    finishedAt: string | null;
    error: DownloadFailure | null;
  };
}

export interface DownloadsOverview {
  active: DownloadQueueItem | null;
  pending: DownloadQueueItem[];
  history: DownloadHistoryItem[];
}

export interface EpisodeDownloadProgress {
  total: number;
  notQueued: number;
  queued: number;
  downloading: number;
  completed: number;
  failed: number;
  cancelled: number;
  unavailable: number;
}

export interface SeriesDownloadProgress {
  series: EpisodeDownloadProgress;
  seasons: { number: number; progress: EpisodeDownloadProgress }[];
  activeEpisode: (Pick<DownloadJob, "bytesDownloaded" | "totalBytes"> & { season: number }) | null;
}
