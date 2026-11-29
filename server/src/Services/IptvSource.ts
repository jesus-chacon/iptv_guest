import { readFile } from "node:fs/promises";

import type { XtreamSource } from "../Definitions/IptvCatalog.js";

export const readXtreamSource = async (file: string | undefined): Promise<XtreamSource> => {
  if (!file) {
    throw new Error("Configura IPTV_SOURCE_FILE en el entorno del servidor.");
  }

  const raw = await readFile(file, "utf8").catch(() => {
    throw new Error("No se pudo leer el archivo indicado por IPTV_SOURCE_FILE.");
  });

  let source: unknown;

  try {
    source = JSON.parse(raw.replace(/^\uFEFF/, ""));
  } catch {
    throw new Error("El archivo de la fuente IPTV contiene JSON no válido.");
  }

  if (!source || typeof source !== "object" || !("type" in source) || source.type !== "credentials") {
    throw new Error('La importación Xtream requiere una fuente con type "credentials".');
  }

  const { url, username, password } = source as Record<string, unknown>;

  if (
    typeof url !== "string" ||
    typeof username !== "string" ||
    !username.trim() ||
    typeof password !== "string" ||
    !password.trim()
  ) {
    throw new Error("La fuente Xtream requiere los campos url, username y password.");
  }

  const endpoint = URL.parse(url);

  if (
    !endpoint ||
    !["https:", "http:"].includes(endpoint.protocol) ||
    endpoint.username ||
    endpoint.password ||
    endpoint.search ||
    endpoint.hash
  ) {
    throw new Error("Indica una URL HTTP o HTTPS de Xtream y guarda las credenciales en campos separados.");
  }

  if (endpoint.pathname.endsWith("/")) {
    endpoint.pathname += "player_api.php";
  }

  return { url: endpoint, username, password };
};
