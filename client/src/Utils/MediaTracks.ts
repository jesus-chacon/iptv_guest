import type { CastTrack } from "../Definitions/Cast";

interface PlaybackTrackLabels {
  number: (number: number) => string;
  original: string;
  forced: string;
  hearingImpaired: string;
}

const mediaTrackLanguage = (track: CastTrack, languages: Intl.DisplayNames) => {
  const language = track.language?.replaceAll("_", "-");

  if (!language || language.toLowerCase() === "und") return "";

  try {
    return languages.of(language) ?? language;
  } catch {
    return language;
  }
};

export const mediaTrackLabel = (track: CastTrack, languages: Intl.DisplayNames, fallback: string) =>
  [mediaTrackLanguage(track, languages), track.title].filter(Boolean).join(" · ") || fallback;

const playbackTrackLabel = (track: CastTrack, languages: Intl.DisplayNames, labels: PlaybackTrackLabels) => {
  const language = mediaTrackLanguage(track, languages);
  const { locale } = languages.resolvedOptions();
  const localized = language.charAt(0).toLocaleUpperCase(locale) + language.slice(1);
  const name = track.title || localized || labels.number(track.id + 1);
  const qualifiers = [
    track.isOriginal && !/\boriginal\b/i.test(name) && labels.original,
    track.isForced && !/\b(?:forced|forzad[oa]s?)\b/i.test(name) && labels.forced,
    track.isHearingImpaired &&
      !/\b(?:sdh|hearing[ -]impaired|sord[oa]s)\b/i.test(name) &&
      labels.hearingImpaired,
  ].filter(Boolean);
  const label = [name, ...qualifiers.map((qualifier) => `[${qualifier}]`)].join(" ");

  return localized && (track.title || qualifiers.length) ? `${label} - [${localized}]` : label;
};

export const mediaTrackOptions = (
  tracks: CastTrack[],
  languages: Intl.DisplayNames,
  labels: PlaybackTrackLabels
) => {
  const options = tracks.map((track) => ({
    label: playbackTrackLabel(track, languages, labels),
    value: String(track.id),
  }));

  return options.map((option) => {
    const duplicate = options.some((other) => other.value !== option.value && other.label === option.label);

    if (!duplicate) return option;

    return { ...option, label: `${option.label} · ${labels.number(Number(option.value) + 1)}` };
  });
};
