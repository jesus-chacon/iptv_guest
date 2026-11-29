import { resolve } from "node:path";
import { config } from "dotenv";

import type { LevelWithSilent } from "pino";

config({ quiet: true });

const LOG_LEVELS: Partial<Record<string, LevelWithSilent>> = {
  NONE: "silent",
  INFO: "info",
  WARN: "warn",
  DANGER: "error",
};

const configuredPort = process.env.PORT?.trim() || "3001";
const port = Number(configuredPort);

if (!/^\d+$/.test(configuredPort) || !Number.isInteger(port) || port < 1 || port > 65_535) {
  throw new Error("PORT must be an integer from 1 to 65535.");
}

const sourceFile = process.env.IPTV_SOURCE_FILE?.trim();
const debugLevel = process.env.DEBUG_LEVEL?.trim().toUpperCase() || "INFO";
const downloadDir = process.env.IPTV_DOWNLOAD_DIR?.trim() || "./var/contenido";
const configuredCastOrigin = process.env.IPTV_CAST_MEDIA_ORIGIN?.trim();
const castOrigin = configuredCastOrigin ? URL.parse(configuredCastOrigin) : null;

if (
  configuredCastOrigin &&
  (!castOrigin ||
    (castOrigin.protocol !== "https:" && castOrigin.protocol !== "http:") ||
    castOrigin.username ||
    castOrigin.password ||
    castOrigin.pathname !== "/" ||
    castOrigin.search ||
    castOrigin.hash)
) {
  throw new Error("IPTV_CAST_MEDIA_ORIGIN must be an HTTP or HTTPS origin without a path or credentials.");
}

export const environment = {
  host: process.env.HOST?.trim() || "127.0.0.1",
  port,
  logLevel: LOG_LEVELS[debugLevel] ?? "info",
  sqlitePath: resolve(process.env.SQLITE_PATH?.trim() || "./var/iptv.sqlite"),
  iptvSourceFile: sourceFile ? resolve(sourceFile) : undefined,
  iptvDownloadDir: resolve(downloadDir),
  iptvCastCacheDir: resolve(downloadDir, ".cast"),
  iptvCastMediaOrigin: castOrigin?.origin,
};
