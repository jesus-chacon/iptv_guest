import { pino } from "pino";
import { pinoHttp } from "pino-http";

import type { IncomingMessage, ServerResponse } from "node:http";
import type { LevelWithSilent, Logger } from "pino";

export const createLogger = (level: LevelWithSilent) =>
  pino({
    level,
    transport: {
      target: "pino-pretty",
      options: {
        colorize: true,
        translateTime: "SYS:dd-mm-yyyy HH:MM:ss",
        ignore: "pid,hostname",
        singleLine: true,
      },
    },
  });

export const createHttpLogger = (logger: Logger) =>
  pinoHttp({
    logger,
    wrapSerializers: false,
    serializers: {
      req: ({ method, url }: IncomingMessage) => ({
        method,
        path: url?.startsWith("/") ? url.split("?", 1)[0] : URL.parse(url ?? "")?.pathname,
      }),
      res: ({ statusCode }: ServerResponse) => ({ statusCode }),
      err: () => undefined,
    },
    customLogLevel: (_request, response, error) => {
      if (error || response.err || response.statusCode >= 500) return "error";
      if (!response.writableFinished || response.statusCode >= 400) return "warn";

      return "info";
    },
    customSuccessMessage: (_request, response) =>
      response.writableFinished ? "Petición HTTP completada" : "Petición HTTP interrumpida",
    customErrorMessage: () => "Error en petición HTTP",
  });
