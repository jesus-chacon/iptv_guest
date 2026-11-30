import type { CastPlayback, CastPreparation, CastTracks } from "../Definitions/Cast";

const REQUEST_TIMEOUT_MS = 20_000;
const POLL_INTERVAL_MS = 1_000;

export class CastApiError extends Error {
  constructor(public readonly code: string) {
    super(code);
  }
}

const request = async <T>(url: string, signal: AbortSignal, method = "GET"): Promise<T> => {
  const response = await fetch(url, {
    method,
    signal: AbortSignal.any([signal, AbortSignal.timeout(REQUEST_TIMEOUT_MS)]),
    cache: "no-store",
  });

  if (!response.ok) {
    const result = (await response.json().catch(() => null)) as { error?: string } | null;

    throw new CastApiError(result?.error ?? "cast_request_failed");
  }

  return (await response.json()) as T;
};

const delay = (signal: AbortSignal) =>
  new Promise<void>((resolve, reject) => {
    signal.throwIfAborted();

    const stop = () => {
      window.clearTimeout(timer);
      reject(signal.reason);
    };
    const timer = window.setTimeout(() => {
      signal.removeEventListener("abort", stop);
      resolve();
    }, POLL_INTERVAL_MS);

    signal.addEventListener("abort", stop, { once: true });
  });

export const readCastTracks = (id: string, signal: AbortSignal) =>
  request<CastTracks>(`/api/downloads/${id}/cast`, signal);

export const prepareCast = async (
  id: string,
  audio: number | null,
  bitmap: number | null,
  signal: AbortSignal,
  onProgress: (percent: number | null) => void,
  browser?: { preferOriginal: boolean }
): Promise<CastPlayback> => {
  const url = `/api/downloads/${id}/cast`;
  const selection = new URLSearchParams();

  if (browser) selection.set("target", "browser");
  if (browser?.preferOriginal) selection.set("original", "1");
  if (audio !== null) selection.set("audio", String(audio));
  if (bitmap !== null) selection.set("bitmap", String(bitmap));

  let state = await request<CastPreparation>(`${url}?${selection}`, signal, "POST");

  while (state.status === "preparing") {
    onProgress(state.percent);
    await delay(signal);
    state = await request<CastPreparation>(`${url}/${state.key}${browser ? "?target=browser" : ""}`, signal);
  }

  if (state.status === "failed") throw new CastApiError(state.error);

  return state;
};
