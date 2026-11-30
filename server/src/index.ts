import express from "express";

import { createCastPreparation } from "./Actions/CastPreparation.js";
import { createDownloadQueue } from "./Actions/DownloadQueue.js";
import { createPreviews } from "./Actions/Preview.js";
import { createCastRouter } from "./Routes/Cast.js";
import { createCatalogRouter } from "./Routes/Catalog.js";
import { createDownloadsRouter } from "./Routes/Downloads.js";
import { createHealthRouter } from "./Routes/Health.js";
import { createPreviewRouter } from "./Routes/Preview.js";
import { openDatabase } from "./Services/Database.js";
import { environment } from "./Utils/Environment.js";
import { createHttpLogger, createLogger } from "./Utils/Logger.js";

const app = express();
const logger = createLogger(environment.logLevel);
const database = openDatabase(environment.sqlitePath);
const downloads = createDownloadQueue(
  database,
  environment.iptvDownloadDir,
  environment.iptvSourceFile,
  logger
);
const cast = createCastPreparation(
  downloads,
  environment.iptvDownloadDir,
  environment.iptvCastCacheDir,
  logger
);
const previews = createPreviews(database, environment.iptvSourceFile);

app.disable("x-powered-by");
app.use(createHttpLogger(logger));
app.use("/api", createHealthRouter(database));
app.use("/api", createCatalogRouter(database));
app.use("/api", createDownloadsRouter(downloads, environment.iptvDownloadDir));
app.use("/api", createCastRouter(cast, environment.iptvCastMediaOrigin));
app.use("/api", createPreviewRouter(previews));

const server = app.listen(environment.port, environment.host, () => {
  logger.info({ host: environment.host, port: environment.port }, "API de IPTV Guest en escucha");
});

server.on("close", async () => {
  previews.stop();
  await Promise.all([downloads.stop(), cast.stop()]);
  database.close();
});

const stop = () => {
  previews.stop();
  void downloads.stop();
  void cast.stop();
  server.close();
};

process.once("SIGINT", stop);
process.once("SIGTERM", stop);
