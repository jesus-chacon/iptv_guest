import type { CastTracks } from "./Cast.js";

export interface PreviewSession extends CastTracks {
  id: string;
  directMp4: boolean;
}
