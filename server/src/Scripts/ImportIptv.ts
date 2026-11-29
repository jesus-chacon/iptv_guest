import { type IptvImportProgress, importIptvCatalog } from "../Actions/ImportIptvCatalog.js";
import { environment } from "../Utils/Environment.js";

const PROGRESS_INTERVAL_MS = 5_000;
const startedAt = performance.now();
let progress: IptvImportProgress | undefined;

const printProgress = () => {
  const seconds = Math.floor((performance.now() - startedAt) / 1_000);
  const elapsed = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;

  if (progress?.stage === "series") {
    const { completed, total } = progress;
    const percent = total === 0 ? 100 : Math.floor((completed / total) * 100);

    console.log(`Series consultadas: ${completed}/${total} (${percent} %). Tiempo: ${elapsed}.`);
    return;
  }

  const message =
    progress?.stage === "saving" ? "Guardando catálogo en SQLite" : "Descargando listados de Xtream";

  console.log(`${message}. Tiempo: ${elapsed}.`);
};

printProgress();

const progressTimer = setInterval(printProgress, PROGRESS_INTERVAL_MS).unref();

try {
  const { movies, series, seasons, episodes } = await importIptvCatalog(
    environment.iptvSourceFile,
    environment.sqlitePath,
    (update) => {
      const previousStage = progress?.stage;
      progress = update;

      if (update.stage !== previousStage) printProgress();
    }
  );

  console.log(`Películas: ${movies}, series: ${series}, temporadas: ${seasons}, episodios: ${episodes}.`);
} catch (error) {
  console.error(error instanceof Error ? error.message : "Falló la importación del catálogo IPTV.");
  process.exitCode = 1;
} finally {
  clearInterval(progressTimer);
}
