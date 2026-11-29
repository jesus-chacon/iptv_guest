import { hasValue, isObject } from "@jcca/shared_things/Utils/Objects";

export const isServerOnline = async (): Promise<boolean> => {
  const response = await fetch("/api/health", {
    cache: "no-store",
    signal: AbortSignal.timeout(5_000),
  });

  if (!response.ok) {
    return false;
  }

  const payload: unknown = await response.json();

  return hasValue(payload) && isObject(payload) && payload.status === "ok";
};
