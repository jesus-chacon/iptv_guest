import { json } from "@jcca/shared_things/Utils/Response";
import { Router } from "express";

import type { DatabaseSync } from "node:sqlite";

import { isDatabaseReady } from "../Services/Database.js";

export const createHealthRouter = (database: DatabaseSync): Router => {
  const router = Router();

  router.get("/health", (_request, response) => {
    response.set("Cache-Control", "no-store");

    if (!isDatabaseReady(database)) {
      response.status(503).json({ status: "unavailable" });
      return;
    }

    json(response, { status: "ok" });
  });

  return router;
};
