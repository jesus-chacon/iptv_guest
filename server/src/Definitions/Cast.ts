export interface CastTrack {
  id: number;
  language: string | null;
  title: string | null;
  isDefault: boolean;
  isOriginal?: boolean;
  isForced?: boolean;
  isHearingImpaired?: boolean;
}

export interface CastSubtitle extends CastTrack {
  mode: "text" | "bitmap" | "unsupported";
}

export interface CastTracks {
  audio: CastTrack[];
  subtitles: CastSubtitle[];
}

export type CastFailure = "cast_tools_unavailable" | "cast_prepare_failed";

export type CastPreparation =
  | { status: "preparing"; key: string; percent: number | null }
  | { status: "failed"; error: CastFailure }
  | {
      status: "ready";
      videoUrl: string;
      subtitles: (CastTrack & { url: string })[];
    };
