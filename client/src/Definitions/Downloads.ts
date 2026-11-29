export type {
  DownloadHistoryItem,
  DownloadJob,
  DownloadQueueItem,
  DownloadsOverview,
  EpisodeDownloadProgress,
  SeriesDownloadProgress,
} from "../../../server/src/Definitions/Downloads";

export type BatchDownloadSubmission = "requesting" | "request_failed";
export type DownloadSubmission = BatchDownloadSubmission | "format_unavailable";
