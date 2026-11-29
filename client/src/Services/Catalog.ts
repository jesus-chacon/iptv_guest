import type { CatalogFilter } from "../Definitions/Catalog";
import type { DownloadJob } from "../Definitions/Downloads";

const REQUEST_TIMEOUT_MS = 10_000;

export class CatalogRequestError extends Error {
  constructor(public readonly status: number) {
    super(`Catalog request failed with HTTP ${status}`);
  }
}

export const catalogPageUrl = ({ kind, search, category, sort, page }: CatalogFilter): string => {
  const params = new URLSearchParams({ q: search, sort, page: String(page) });

  if (category !== null) params.set("category", category);

  return `/api/catalog/${kind}?${params}`;
};

export const readCatalog = async <T>(url: string, signal: AbortSignal): Promise<T> => {
  const response = await fetch(url, {
    signal: AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
    cache: "no-store",
  });

  if (!response.ok) throw new CatalogRequestError(response.status);

  return (await response.json()) as T;
};

export const requestDownload = async <T = DownloadJob>(url: string): Promise<T> => {
  const response = await fetch(url, {
    method: "POST",
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  if (!response.ok) throw new CatalogRequestError(response.status);

  return (await response.json()) as T;
};
