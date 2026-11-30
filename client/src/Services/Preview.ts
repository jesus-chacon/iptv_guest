import type { PreviewSession } from "../../../server/src/Definitions/Preview";

export class PreviewApiError extends Error {
  constructor(public readonly code: string) {
    super(code);
  }
}

export const openPreview = async (path: string, signal: AbortSignal): Promise<PreviewSession> => {
  const response = await fetch(path, {
    method: "POST",
    cache: "no-store",
    signal: AbortSignal.any([signal, AbortSignal.timeout(35_000)]),
  });

  if (!response.ok) {
    const detail = (await response.json().catch(() => null)) as { error?: string } | null;

    throw new PreviewApiError(detail?.error ?? "preview_source_unavailable");
  }

  return (await response.json()) as PreviewSession;
};

export const previewPath = (id: string) => `/api/previews/${id}`;

export const closePreview = (id: string) =>
  fetch(previewPath(id), { method: "DELETE", keepalive: true }).catch(() => {});
