import type { XtreamSource } from "../Definitions/IptvCatalog.js";

export const hasXtreamMediaBody = (
  response: Response
): response is Response & { body: NonNullable<Response["body"]> } => {
  const type = response.headers.get("content-type") ?? "";

  return Boolean(response.body && !/^(text\/|application\/(?:json\b|xml\b))|mpegurl/i.test(type));
};

export const xtreamMediaUrl = (
  source: XtreamSource,
  kind: "movie" | "episode",
  itemId: string,
  extension: string
) => {
  const directory = kind === "movie" ? "movie" : "series";
  const username = encodeURIComponent(source.username);
  const password = encodeURIComponent(source.password);

  return new URL(`${directory}/${username}/${password}/${itemId}.${extension}`, source.url);
};
