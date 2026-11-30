import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import test from "node:test";
import { promisify } from "node:util";
import express from "express";

import type { PreviewSession } from "../src/Definitions/Preview.js";

import { createPreviews } from "../src/Actions/Preview.js";
import { createPreviewRouter } from "../src/Routes/Preview.js";
import { saveIptvCatalog } from "../src/Services/IptvCatalog.js";

const run = promisify(execFile);
const ffmpeg = (args: string[]) => run("ffmpeg", ["-nostdin", "-hide_banner", "-loglevel", "error", ...args]);

test("previsualiza MP4 y tramos de MKV con las pistas elegidas", { timeout: 45_000 }, async (t) => {
  const directory = await mkdtemp(join(tmpdir(), "iptv-preview-"));
  const database = new DatabaseSync(":memory:");
  const config = join(directory, "source.json");
  const mp4 = join(directory, "movie.mp4");
  const mkv = join(directory, "episode.mkv");
  const srt = join(directory, "subtitles.srt");
  const title = { title: "Prueba", posterUrl: null, metadata: {}, categoryIds: [] };
  const previews = createPreviews(database, config);
  const upstreamClosed = Promise.withResolvers<void>();

  t.after(() => {
    previews.stop();
    database.close();
    return rm(directory, { recursive: true, force: true });
  });

  saveIptvCatalog(database, {
    categories: [],
    movies: [
      { ...title, id: "9", extension: "mp4" },
      { ...title, id: "10", extension: "mp4" },
    ],
    series: [
      {
        ...title,
        id: "11",
        seasons: [{ ...title, number: 1, episodes: [{ ...title, id: "51", number: 1, extension: "mkv" }] }],
      },
    ],
  });

  await writeFile(srt, "1\n00:00:05,900 --> 00:00:08,100\nTexto del tramo\n\n");
  await ffmpeg([
    "-f",
    "lavfi",
    "-i",
    "testsrc2=size=160x120:rate=25:duration=13",
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=440:duration=13",
    "-c:v",
    "libx264",
    "-pix_fmt",
    "yuv420p",
    "-profile:v",
    "high",
    "-level:v",
    "4.1",
    "-g",
    "25",
    "-c:a",
    "aac",
    "-metadata:s:a:0",
    "title=Español (España)",
    "-movflags",
    "+faststart",
    mp4,
  ]);
  await ffmpeg([
    "-i",
    mp4,
    "-f",
    "lavfi",
    "-i",
    "sine=frequency=880:duration=13",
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
    "-metadata:s:a:1",
    "title=Original English",
    "-disposition:a:1",
    "+original",
    "-metadata:s:s:0",
    "title=Español (España)",
    "-disposition:s:0",
    "+forced",
    mkv,
  ]);

  const movie = await readFile(mp4);
  const app = express();

  app.get("/movie/fixture/private-credential/9.mp4", (request, response) => {
    if (request.get("Range") !== "bytes=128-") return response.sendFile(mp4);

    response.once("close", () => upstreamClosed.resolve());
    response
      .status(206)
      .type("video/mp4")
      .set("Content-Range", `bytes 128-${movie.length - 1}/${movie.length}`)
      .set("Content-Length", String(movie.length - 128))
      .write(movie.subarray(128, 512));
  });

  app.get("/movie/fixture/private-credential/10.mp4", (_request, response) => {
    response.type("video/mp4").send(movie);
  });
  app.get("/series/fixture/private-credential/51.mkv", (_request, response) => response.sendFile(mkv));
  app.use("/api", createPreviewRouter(previews));

  const server = app.listen(0, "127.0.0.1");

  t.after(
    () =>
      new Promise<void>((resolve) => {
        server.close(() => resolve());
        server.closeAllConnections();
      })
  );
  await once(server, "listening");
  const address = server.address();

  assert(address && typeof address !== "string");
  const origin = `http://127.0.0.1:${address.port}`;
  const api = (path: string, options?: RequestInit) => fetch(new URL(path, origin), options);

  await writeFile(
    config,
    JSON.stringify({
      type: "credentials",
      url: origin,
      username: "fixture",
      password: "private-credential",
    })
  );

  const open = async (path: string) => {
    const response = await api(`/api/previews/${path}`, { method: "POST" });

    assert.equal(response.status, 201, await response.clone().text());

    return (await response.json()) as PreviewSession;
  };

  const unavailable = await api("/api/previews/movies/10", { method: "POST" });

  assert.equal(unavailable.status, 422);
  assert.deepEqual(await unavailable.json(), { error: "preview_seek_unavailable" });

  const direct = await open("movies/9");
  const directPath = `/api/previews/${direct.id}`;

  assert.equal(direct.directMp4, true);
  assert.equal(direct.audio[0]?.title, "Español (España)");

  const partial = await api(`${directPath}/original.mp4`, { headers: { Range: "bytes=70-80" } });

  assert.equal(partial.status, 206);
  assert.deepEqual(Buffer.from(await partial.arrayBuffer()), movie.subarray(70, 81));

  const paused = await api(`${directPath}/original.mp4`, { headers: { Range: "bytes=128-" } });

  assert.equal(paused.status, 206);
  assert.equal((await api(directPath, { method: "DELETE" })).status, 204);
  await upstreamClosed.promise;
  await paused.body?.cancel().catch(() => {});
  assert.equal((await api(`${directPath}/original.mp4`)).status, 404);

  const episode = await open("series/11/episodes/51");
  const path = `/api/previews/${episode.id}`;
  const audio = episode.audio.find((track) => track.language === "eng");
  const subtitle = episode.subtitles.find((track) => track.mode === "text");

  assert.equal(episode.directMp4, false);
  assert.equal(episode.audio.length, 2);
  assert(audio && subtitle);
  assert.equal(audio.title, "Original English");
  assert.equal(audio.isOriginal, true);
  assert.equal(subtitle.title, "Español (España)");
  assert.equal(subtitle.isForced, true);

  const master = await api(`${path}/watch.m3u8?audio=${audio.id}`);
  const playlist = await master.text();

  assert.equal(master.status, 200);
  assert.match(playlist, new RegExp(`captions/${subtitle.id}/index\\.m3u8`));
  assert(!playlist.includes("private-credential"));

  const media = await api(`${path}/video.m3u8?audio=${audio.id}`);

  assert.match(await media.text(), /video\/2\.ts\?audio=\d+\n#EXT-X-ENDLIST/);

  const video = await api(`${path}/video/1.ts?audio=${audio.id}`);
  const segment = join(directory, "segment.ts");

  assert.equal(video.status, 200, await video.clone().text());
  await writeFile(segment, Buffer.from(await video.arrayBuffer()));

  const { stdout } = await run("ffprobe", [
    "-v",
    "error",
    "-show_entries",
    "stream=codec_name:format=start_time",
    "-of",
    "json",
    segment,
  ]);
  const probe = JSON.parse(stdout) as { streams: { codec_name: string }[]; format: { start_time: string } };

  assert.deepEqual(
    probe.streams.map((stream) => stream.codec_name),
    ["h264", "aac"]
  );
  assert(Math.abs(Number(probe.format.start_time) - 6) < 0.2);

  const { stdout: samples } = await run(
    "ffmpeg",
    ["-v", "error", "-i", segment, "-vn", "-ac", "1", "-ar", "8000", "-t", "0.2", "-f", "s16le", "pipe:1"],
    { encoding: "buffer" }
  );
  let cycles = 0;

  for (let offset = 2; offset < samples.length; offset += 2) {
    if (samples.readInt16LE(offset - 2) < 0 && samples.readInt16LE(offset) >= 0) cycles++;
  }

  assert(cycles > 150 && cycles < 195, `Expected selected 880 Hz audio, got ${cycles} cycles in 0.2 s`);

  const captions = await api(`${path}/captions/${subtitle.id}/1.vtt`);

  assert.equal(captions.status, 200);
  assert.match(await captions.text(), /^WEBVTT[\s\S]*Texto del tramo/);
  assert.equal((await api(`${path}/video/99.ts?audio=${audio.id}`)).status, 404);
  assert.equal((await api(path, { method: "DELETE" })).status, 204);

  const downloadTable = database.prepare("SELECT name FROM sqlite_master WHERE name = 'iptv_downloads'");

  assert.equal(downloadTable.get(), undefined);
});
