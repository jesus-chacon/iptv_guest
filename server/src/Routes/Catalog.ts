import { Router } from "express";

import type { DatabaseSync } from "node:sqlite";
import type { CatalogKind, CatalogSort } from "../Definitions/CatalogRead.js";

import { createCatalogReader } from "../Services/CatalogRead.js";

const isKind = (value: unknown): value is CatalogKind => value === "movies" || value === "series";
const isSort = (value: unknown): value is CatalogSort =>
  value === "az" || value === "recent" || value === "rating";
const isId = (value: unknown): value is string => typeof value === "string" && /^[1-9]\d*$/.test(value);

const wholeNumber = (value: unknown): number | null => {
  if (typeof value !== "string" || !/^\d+$/.test(value)) return null;

  const number = Number(value);

  return Number.isSafeInteger(number) ? number : null;
};

export const createCatalogRouter = (database: DatabaseSync): Router => {
  const router = Router();
  const catalog = createCatalogReader(database);

  router.get("/catalog/:kind", (request, response) => {
    const { kind } = request.params;
    const { q = "", category = null, sort = "az", page: rawPage = "1" } = request.query;
    const page = wholeNumber(rawPage);

    if (
      !isKind(kind) ||
      !isSort(sort) ||
      page === null ||
      page < 1 ||
      typeof q !== "string" ||
      q.length > 150 ||
      (category !== null && !isId(category))
    ) {
      return response.status(400).json({ error: "invalid_catalog_query" });
    }

    return response.json(catalog.getPage({ kind, search: q.trim(), category, sort, page }));
  });

  router.get("/catalog/:kind/:id", (request, response) => {
    const { kind, id } = request.params;
    const detail = isKind(kind) && isId(id) ? catalog.getDetail(kind, id) : null;

    if (!detail) return response.status(404).json({ error: "title_not_found" });

    return response.json(detail);
  });

  router.get("/catalog/series/:id/seasons/:season", (request, response) => {
    const { id, season: rawSeason } = request.params;
    const season = wholeNumber(rawSeason);
    const episodes = isId(id) && season !== null ? catalog.getEpisodes(id, season) : null;

    if (!episodes) return response.status(404).json({ error: "season_not_found" });

    return response.json(episodes);
  });

  return router;
};
