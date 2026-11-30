import { execFile } from "node:child_process";
import { promisify } from "node:util";

import { inspectCastMedia, mediaVideoFilter } from "./CastMedia.js";

export type PreviewMedia = Awaited<ReturnType<typeof inspectCastMedia>>;
export type PreviewFormat = "mp4" | "mkv";

const run = promisify(execFile);
const PTS_OFFSET = 0.1;
const SUBTITLE_LOOKBACK = 10;

const inputArguments = (url: URL, format: PreviewFormat, start?: number, duration?: number) => [
  "-protocol_whitelist",
  "http,https,tcp,tls",
  "-rw_timeout",
  "12000000",
  "-seekable",
  "1",
  "-headers",
  "Accept-Encoding: identity\r\n",
  ...(url.protocol === "https:" ? ["-tls_verify", "1"] : []),
  "-f",
  format === "mkv" ? "matroska" : "mov",
  ...(start === undefined ? [] : ["-ss", String(start)]),
  ...(duration === undefined ? [] : ["-t", String(duration)]),
  "-i",
  url.href,
];

export const inspectPreviewMedia = (
  url: URL,
  format: PreviewFormat,
  signal: AbortSignal,
  loadMp4TrackNames: () => Promise<Map<number, string>>
) => inspectCastMedia(url.href, format, signal, inputArguments(url, format), loadMp4TrackNames);

const runSegment = async (args: string[], signal: AbortSignal) => {
  const { stdout } = await run("ffmpeg", ["-nostdin", "-hide_banner", "-loglevel", "error", ...args], {
    signal,
    timeout: 30_000,
    maxBuffer: 16 * 1024 * 1024,
    encoding: "buffer",
  });

  return stdout;
};

interface SegmentOptions {
  url: URL;
  format: PreviewFormat;
  start: number;
  duration: number;
  signal: AbortSignal;
}

export const previewVideoSegment = (
  options: SegmentOptions,
  media: PreviewMedia,
  audioId: number | null,
  bitmapId: number | null
) => {
  const preroll = bitmapId === null ? 0 : Math.min(options.start, SUBTITLE_LOOKBACK);

  return runSegment(
    [
      ...inputArguments(options.url, options.format, options.start - preroll, options.duration + preroll),
      ...(preroll ? ["-ss", String(preroll)] : []),
      "-t",
      String(options.duration),
      "-filter_complex_threads",
      "2",
      "-filter_complex",
      mediaVideoFilter(media.videoId, bitmapId, 25),
      "-map",
      "[video]",
      "-c:v",
      "libx264",
      "-threads:v",
      "2",
      "-preset",
      "veryfast",
      "-tune",
      "zerolatency",
      "-profile:v",
      "high",
      "-level:v",
      "4.1",
      "-pix_fmt",
      "yuv420p",
      "-maxrate",
      "12M",
      "-bufsize",
      "16M",
      ...(audioId === null
        ? []
        : ["-map", `0:${audioId}`, "-c:a", "aac", "-ac", "2", "-ar", "48000", "-b:a", "160k"]),
      "-sn",
      "-map_metadata",
      "-1",
      "-muxdelay",
      "0",
      "-mpegts_copyts",
      "1",
      "-output_ts_offset",
      String(options.start + PTS_OFFSET),
      "-mpegts_flags",
      "+initial_discontinuity",
      "-f",
      "mpegts",
      "pipe:1",
    ],
    options.signal
  );
};

const seconds = (timestamp: string) =>
  timestamp.split(":").reduce((time, part) => time * 60 + Number(part), 0);

export const previewSubtitleSegment = async (options: SegmentOptions, trackId: number) => {
  const start = Math.max(0, options.start - SUBTITLE_LOOKBACK);
  const from = options.start - start;
  const until = from + options.duration;
  const output = await runSegment(
    [
      ...inputArguments(options.url, options.format, start, until),
      "-t",
      String(until),
      "-map",
      `0:${trackId}`,
      "-c:s",
      "webvtt",
      "-f",
      "webvtt",
      "pipe:1",
    ],
    options.signal
  );
  const cues = output
    .toString("utf8")
    .split(/\r?\n\r?\n/)
    .filter((cue) => {
      const times = /(?:^|\n)([\d:.]+)\s+-->\s+([\d:.]+)/.exec(cue);

      return times && seconds(times[1]) < until && seconds(times[2]) > from;
    });
  const timestamp = Math.round((start + PTS_OFFSET) * 90_000);

  return `WEBVTT\nX-TIMESTAMP-MAP=LOCAL:00:00:00.000,MPEGTS:${timestamp}\n\n${cues.join("\n\n")}\n`;
};
