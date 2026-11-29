import { downloadXtreamCatalog } from "../Integrations/XtreamCatalog.js";
import { openDatabase } from "../Services/Database.js";
import { saveIptvCatalog } from "../Services/IptvCatalog.js";
import { readXtreamSource } from "../Services/IptvSource.js";

export type IptvImportProgress = { stage: "series"; completed: number; total: number } | { stage: "saving" };

export const importIptvCatalog = async (
  sourceFile: string | undefined,
  sqlitePath: string,
  onProgress?: (progress: IptvImportProgress) => void
) => {
  const source = await readXtreamSource(sourceFile);
  const catalog = await downloadXtreamCatalog(source, (completed, total) => {
    onProgress?.({ stage: "series", completed, total });
  });

  onProgress?.({ stage: "saving" });

  const database = openDatabase(sqlitePath);

  try {
    saveIptvCatalog(database, catalog);
  } finally {
    database.close();
  }

  const seasons = catalog.series.flatMap((series) => series.seasons);

  return {
    movies: catalog.movies.length,
    series: catalog.series.length,
    seasons: seasons.length,
    episodes: seasons.reduce((count, season) => count + season.episodes.length, 0),
  };
};
