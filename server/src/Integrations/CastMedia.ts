import { execFile, spawn } from "node:child_process";
import { createInterface } from "node:readline";
import { promisify } from "node:util";

import type { CastSubtitle, CastTrack, CastTracks } from "../Definitions/Cast.js";

import { readFileMp4TrackNames } from "./Mp4TrackNames.js";

interface ProbeStream {
  index: number;
  id?: string;
  codec_type: string;
  codec_name?: string;
  profile?: string;
  pix_fmt?: string;
  level?: number;
  width?: number;
  height?: number;
  channels?: number;
  avg_frame_rate?: string;
  disposition?: {
    default?: number;
    attached_pic?: number;
    original?: number;
    forced?: number;
    hearing_impaired?: number;
  };
  tags?: { language?: string; title?: string; name?: string };
}

interface ProbeResult {
  streams?: ProbeStream[];
  format?: { format_name?: string; duration?: string; tags?: { name?: string } };
}

const TEXT_SUBTITLES = new Set(["subrip", "ass", "ssa", "webvtt", "mov_text", "text"]);
const BITMAP_SUBTITLES = new Set(["hdmv_pgs_subtitle", "dvd_subtitle"]);
const H264_PROFILES = new Set(["Constrained Baseline", "Baseline", "Main", "High"]);
const runProbe = promisify(execFile);

export const castInputArguments = (path: string, extension: string) => [
  "-protocol_whitelist",
  "file",
  "-f",
  extension === "mkv" ? "matroska" : "mov",
  "-i",
  path,
];

const toTrack = (stream: ProbeStream, trackNames?: Map<number, string>): CastTrack => ({
  id: stream.index,
  language: stream.tags?.language?.trim() || null,
  title:
    stream.tags?.title?.trim() || stream.tags?.name?.trim() || trackNames?.get(Number(stream.id)) || null,
  isDefault: stream.disposition?.default === 1,
  isOriginal: stream.disposition?.original === 1,
  isForced: stream.disposition?.forced === 1,
  isHearingImpaired: stream.disposition?.hearing_impaired === 1,
});

const toSubtitle = (stream: ProbeStream, trackNames?: Map<number, string>): CastSubtitle => {
  const codec = stream.codec_name ?? "";
  const mode = TEXT_SUBTITLES.has(codec) ? "text" : BITMAP_SUBTITLES.has(codec) ? "bitmap" : "unsupported";

  return { ...toTrack(stream, trackNames), mode };
};

export const inspectCastMedia = async (
  path: string,
  extension: string,
  signal: AbortSignal,
  input = castInputArguments(path, extension),
  loadMp4TrackNames = () => readFileMp4TrackNames(path, signal)
) => {
  const metadata = extension === "mp4" ? ["-export_all", "1"] : [];
  const { stdout } = await runProbe(
    "ffprobe",
    ["-v", "error", "-show_streams", "-show_format", "-of", "json", ...metadata, ...input],
    { signal, timeout: 15_000, maxBuffer: 2 * 1024 * 1024 }
  );
  const probe = JSON.parse(stdout) as ProbeResult;
  const streams = probe.streams ?? [];
  // Older FFmpeg versions export the last track name as a file-level tag.
  const trackNames =
    extension === "mp4" && probe.format?.tags?.name
      ? await loadMp4TrackNames().catch(() => undefined)
      : undefined;
  const videoStreams = streams.filter(
    (stream) => stream.codec_type === "video" && stream.disposition?.attached_pic !== 1
  );
  const video = videoStreams.find((stream) => stream.disposition?.default === 1) ?? videoStreams[0];

  if (!video?.width || !video.height) throw new Error("Video stream not found");

  const audio = streams.filter((stream) => stream.codec_type === "audio");
  const subtitles = streams
    .filter((stream) => stream.codec_type === "subtitle")
    .map((stream) => toSubtitle(stream, trackNames));
  const [frames, seconds] = (video.avg_frame_rate ?? "").split("/").map(Number);
  const frameRate = frames / seconds;
  const limit = video.width <= 1280 && video.height <= 720 ? 60 : 30;
  const copyVideo =
    video.codec_name === "h264" &&
    H264_PROFILES.has(video.profile ?? "") &&
    video.pix_fmt === "yuv420p" &&
    (video.level ?? -1) > 0 &&
    (video.level ?? 0) <= 41 &&
    video.width <= 1920 &&
    video.height <= 1080 &&
    frameRate > 0 &&
    frameRate <= limit;

  return {
    videoId: video.index,
    extension,
    frameRate,
    copyVideo,
    duration: Number(probe.format?.duration) || 0,
    isMp4: extension === "mp4" && Boolean(probe.format?.format_name?.split(",").includes("mp4")),
    singleVideo: videoStreams.length === 1,
    audio: audio.map((stream) => ({
      ...toTrack(stream, trackNames),
      canCopy:
        stream.codec_name === "aac" && stream.profile === "LC" && [1, 2].includes(stream.channels ?? 0),
    })),
    subtitles,
  };
};

export const publicMediaTracks = ({
  audio,
  subtitles,
}: Awaited<ReturnType<typeof inspectCastMedia>>): CastTracks => ({
  audio: audio.map(({ canCopy: _canCopy, ...track }) => track),
  subtitles,
});

export const runCastFfmpeg = (args: string[], signal: AbortSignal, onTime?: (seconds: number) => void) =>
  new Promise<void>((resolve, reject) => {
    const child = spawn(
      "ffmpeg",
      ["-nostdin", "-hide_banner", "-loglevel", "error", "-nostats", "-progress", "pipe:1", ...args],
      { signal, stdio: ["ignore", "pipe", "ignore"] }
    );
    const lines = createInterface({ input: child.stdout });
    let processError: Error | undefined;

    lines.on("line", (line) => {
      if (onTime && line.startsWith("out_time_us=")) {
        const microseconds = Number(line.slice("out_time_us=".length));

        if (Number.isFinite(microseconds)) onTime(microseconds / 1_000_000);
      }
    });
    child.on("error", (error) => {
      processError = error;
    });
    child.once("close", (code) => {
      lines.close();

      if (code === 0 && !processError) resolve();
      else reject(processError ?? new Error(`FFmpeg exited with code ${code}`));
    });
  });

export const castVideoArguments = (
  media: Awaited<ReturnType<typeof inspectCastMedia>>,
  source: string,
  target: string,
  audioId: number | null,
  bitmapId: number | null
) => {
  const audio = media.audio.find((track) => track.id === audioId);
  const copyVideo = media.copyVideo && bitmapId === null;
  const args = castInputArguments(source, media.extension);

  if (copyVideo) {
    args.push("-map", `0:${media.videoId}`, "-c:v", "copy");
  } else {
    args.push(
      "-filter_complex",
      mediaVideoFilter(media.videoId, bitmapId, media.frameRate > 30 || !media.frameRate ? 30 : undefined),
      "-map",
      "[video]",
      "-c:v",
      "libx264",
      "-preset",
      "veryfast",
      "-profile:v",
      "high",
      "-level:v",
      "4.1",
      "-pix_fmt",
      "yuv420p",
      "-maxrate",
      "20M",
      "-bufsize",
      "25M"
    );
  }

  if (audio) {
    args.push("-map", `0:${audio.id}`, "-c:a", audio.canCopy ? "copy" : "aac");
    if (!audio.canCopy) args.push("-ac", "2", "-b:a", "192k");
  }

  return [...args, "-map_chapters", "-1", "-sn", "-movflags", "+faststart", target];
};

export const mediaVideoFilter = (videoId: number, bitmapId: number | null, frameRate?: number) => {
  const scale =
    "scale='min(1920,iw)':'min(1080,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2";
  const filters = frameRate === undefined ? scale : `${scale},fps=${frameRate}`;
  const input =
    bitmapId === null ? `[0:${videoId}]` : `[0:${videoId}][0:${bitmapId}]overlay=eof_action=pass,`;

  return `${input}${filters}[video]`;
};
