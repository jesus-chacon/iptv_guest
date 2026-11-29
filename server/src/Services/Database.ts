import { mkdirSync } from "node:fs";
import { dirname } from "node:path";
import { DatabaseSync } from "node:sqlite";

export const openDatabase = (databasePath: string): DatabaseSync => {
  mkdirSync(dirname(databasePath), { recursive: true });

  return new DatabaseSync(databasePath);
};

export const isDatabaseReady = (database: DatabaseSync): boolean => {
  try {
    database.prepare("PRAGMA schema_version").get();
  } catch {
    return false;
  }

  return true;
};
