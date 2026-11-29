export type {
  CastPreparation,
  CastSubtitle,
  CastTrack,
  CastTracks,
} from "../../../server/src/Definitions/Cast";

import type { CastPreparation } from "../../../server/src/Definitions/Cast";

export type CastPlayback = Extract<CastPreparation, { status: "ready" }>;
