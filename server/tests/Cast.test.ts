import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { setTimeout } from "node:timers/promises";
import { promisify } from "node:util";
import express from "express";
import { pino } from "pino";

import type { CastPreparation, CastTrack, CastTracks } from "../src/Definitions/Cast.js";

import { mediaTrackOptions } from "../../client/src/Utils/MediaTracks.js";
import { createCastPreparation } from "../src/Actions/CastPreparation.js";
import { readFileMp4TrackNames } from "../src/Integrations/Mp4TrackNames.js";
import { createCastRouter } from "../src/Routes/Cast.js";

const ffmpeg = (args: string[]) =>
  promisify(execFile)("ffmpeg", ["-nostdin", "-hide_banner", "-loglevel", "error", ...args]);

test("prepara MP4 y MKV para Cast con audio elegido y subtítulos WebVTT", { timeout: 30_000 }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "iptv-cast-"));
  const movieId = randomUUID();
  const episodeId = randomUUID();
  const incompatibleId = randomUUID();
  const files = new Map([
    [movieId, "movie.mp4"],
    [episodeId, "episode.mkv"],
    [incompatibleId, "incompatible.mp4"],
  ]);
  const cast = createCastPreparation(
    {
      getCompleted: (id) => {
        const relativePath = files.get(id);

        return relativePath ? { relativePath } : undefined;
      },
    },
    directory,
    join(directory, ".cast"),
    pino({ level: "silent" })
  );
  const app = express();
  const mediaOrigin = "https://media.example.com";

  app.use("/api", createCastRouter(cast, mediaOrigin));

  const server = app.listen(0, "127.0.0.1");

  t.after(async () => {
    await cast.stop();
    await new Promise<void>((resolve) => {
      server.close(() => resolve());
      server.closeAllConnections();
    });
    await rm(directory, { recursive: true, force: true });
  });

  await once(server, "listening");

  const address = server.address();

  assert(address && typeof address !== "string");

  const origin = `http://127.0.0.1:${address.port}`;
  const api = (path: string, options?: RequestInit) => fetch(new URL(path, origin), options);
  const route = (id: string) => `/api/downloads/${id}/cast`;
  const post = { method: "POST" };
  const browserQuery = "?target=browser";
  const mp4 = join(directory, "movie.mp4");
  const mkv = join(directory, "episode.mkv");
  const srt = join(directory, "subtitles.srt");
  const incompatible = join(directory, "incompatible.mp4");

  await writeFile(srt, "1\n00:00:00,100 --> 00:00:01,100\nTexto de prueba\n\n");
  await ffmpeg([
    "-f",
    "lavfi",
    "-i",
    "color=c=blue:s=160x120:r=25:d=1.5",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=440:duration=1.5",
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-profile:v",
    "high",
    "-level:v",
    "4.1",
    "-c:a",
    "aac",
    "-metadata:s:a:0",
    "language=spa",
    "-metadata:s:a:0",
    "title=Español (España)",
    mp4,
  ]);
  await ffmpeg([
    "-i",
    mp4,
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=880:duration=1.5",
    "-i",
    srt,
    "-map",
    "0:v",
    "-map",
    "0:a",
    "-map",
    "1:a",
    "-map",
    "2:s",
    "-c:v",
    "copy",
    "-c:a:0",
    "copy",
    "-c:a:1",
    "flac",
    "-c:s",
    "srt",
    "-metadata:s:a:1",
    "language=eng",
    "-metadata:s:a:0",
    "title=Español (España)",
    "-metadata:s:a:1",
    "title=Inglés [Original]",
    "-disposition:a:1",
    "+original",
    "-metadata:s:s:0",
    "language=spa",
    "-disposition:s:0",
    "+forced+hearing_impaired",
    mkv,
  ]);
  await ffmpeg(["-i", mp4, "-c:v", "mpeg4", "-c:a", "copy", incompatible]);

  const waitForVideo = async (id: string, response: Response, query = "") => {
    assert(response.ok);

    let state = (await response.json()) as CastPreparation;

    while (state.status === "preparing") {
      const { key } = state;

      await setTimeout(40);
      state = (await (await api(`${route(id)}/${key}${query}`)).json()) as CastPreparation;
    }

    assert(state.status === "ready", JSON.stringify(state));
    return state;
  };

  assert.equal((await api(route(randomUUID()))).status, 404);

  const mp4Tracks = (await (await api(route(movieId))).json()) as CastTracks;
  const mp4Names = await readFileMp4TrackNames(mp4, AbortSignal.timeout(5000));

  assert.equal(mp4Tracks.audio[0]?.title, "Español (España)");
  assert.equal(mp4Names.get(2), "Español (España)");

  const direct = await waitForVideo(movieId, await api(route(movieId), post));
  const directUrl = new URL(direct.videoUrl);

  assert.equal(directUrl.origin, mediaOrigin);
  assert.deepEqual(Buffer.from(await (await api(directUrl.pathname)).arrayBuffer()), await readFile(mp4));

  const converted = await waitForVideo(incompatibleId, await api(route(incompatibleId), post));
  const convertedFile = join(directory, "converted.mp4");
  const convertedResponse = await api(new URL(converted.videoUrl).pathname);

  assert(convertedResponse.ok);
  await writeFile(convertedFile, Buffer.from(await convertedResponse.arrayBuffer()));

  const convertedVideo = await promisify(execFile)("ffprobe", [
    "-v",
    "error",
    "-select_streams",
    "v",
    "-show_entries",
    "stream=codec_name",
    "-of",
    "json",
    convertedFile,
  ]);

  assert.deepEqual(JSON.parse(convertedVideo.stdout).streams, [{ codec_name: "h264" }]);

  const browserOriginalResponse = await api(`${route(incompatibleId)}${browserQuery}&original=1`, post);

  assert.equal(browserOriginalResponse.status, 202);
  const browserOriginal = await waitForVideo(incompatibleId, browserOriginalResponse, browserQuery);

  assert.match(browserOriginal.videoUrl, /^\/api\//);
  assert.notEqual(browserOriginal.videoUrl, new URL(converted.videoUrl).pathname);
  assert.deepEqual(
    Buffer.from(await (await api(browserOriginal.videoUrl)).arrayBuffer()),
    await readFile(incompatible)
  );

  const browserCompatible = await waitForVideo(
    incompatibleId,
    await api(`${route(incompatibleId)}${browserQuery}`, post),
    browserQuery
  );

  assert.equal(browserCompatible.videoUrl, new URL(converted.videoUrl).pathname);

  const { audio, subtitles } = (await (await api(route(episodeId))).json()) as CastTracks;
  const english = audio.find((track) => track.language === "eng");
  const text = subtitles.find((track) => track.language === "spa");

  assert.equal(audio.length, 2);
  assert(english);
  assert(text);
  assert.equal(text.mode, "text");
  assert.equal(english.isOriginal, true);
  assert.equal(text.isForced, true);
  assert.equal(text.isHearingImpaired, true);

  const languages = new Intl.DisplayNames("es", { type: "language", fallback: "none" });
  const trackLabels = (tracks: CastTrack[]) =>
    mediaTrackOptions(tracks, languages, {
      number: (number) => `Pista ${number}`,
      original: "Original",
      forced: "Forzados",
      hearingImpaired: "Para personas sordas",
    }).map(({ label }) => label);

  assert.deepEqual(trackLabels(audio), ["Español (España) - [Español]", "Inglés [Original] - [Inglés]"]);
  assert.deepEqual(trackLabels(subtitles), ["Español [Forzados] [Para personas sordas] - [Español]"]);

  const unnamed = { language: "spa", title: null, isDefault: false };

  assert.deepEqual(
    trackLabels([
      { ...unnamed, id: 2 },
      { ...unnamed, id: 3 },
    ]),
    ["Español · Pista 3", "Español · Pista 4"]
  );
  assert.equal((await api(`${route(episodeId)}?audio=999`, post)).status, 422);

  const aac = await waitForVideo(episodeId, await api(route(episodeId), post));
  const selection = `${route(episodeId)}?audio=${english.id}`;
  const selected = await waitForVideo(episodeId, await api(selection, post));

  assert.notEqual(aac.videoUrl, selected.videoUrl);
  assert.deepEqual(await (await api(selection, post)).json(), selected);

  const selectedPath = new URL(selected.videoUrl).pathname;
  const range = await api(selectedPath, {
    headers: { Origin: "https://www.gstatic.com", Range: "bytes=0-7" },
  });

  assert.equal(range.status, 206);
  assert.equal(range.headers.get("access-control-allow-origin"), "https://www.gstatic.com");
  assert.equal((await range.arrayBuffer()).byteLength, 8);

  const selectedFile = join(directory, "selected.mp4");

  await writeFile(selectedFile, Buffer.from(await (await api(selectedPath)).arrayBuffer()));

  const { stdout } = await promisify(execFile)("ffprobe", [
    "-v",
    "error",
    "-select_streams",
    "a",
    "-show_entries",
    "stream=codec_name:stream_tags=language",
    "-of",
    "json",
    selectedFile,
  ]);

  assert.deepEqual(JSON.parse(stdout).streams, [{ codec_name: "aac", tags: { language: "eng" } }]);

  const caption = selected.subtitles.find((track) => track.id === text.id);

  assert(caption);

  const vtt = await api(new URL(caption.url).pathname);

  assert.match(vtt.headers.get("content-type") ?? "", /^text\/vtt/);
  assert.match(await vtt.text(), /^WEBVTT[\s\S]*Texto de prueba/);

  const browserSelection = await api(`${selection}&target=browser`, post);

  assert.equal(browserSelection.status, 200);
  assert.deepEqual(await browserSelection.json(), {
    ...selected,
    videoUrl: selectedPath,
    subtitles: selected.subtitles.map((track) => ({ ...track, url: new URL(track.url).pathname })),
  });
});
