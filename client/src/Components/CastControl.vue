<script setup lang="ts">
import { Button, Select } from "@jcca/share_components/core";
import { computed, onBeforeUnmount, ref, shallowRef } from "vue";
import { useI18n } from "vue-i18n";

import type { CastPlayback, CastTrack, CastTracks } from "../Definitions/Cast";

import { CastApiError, prepareCast, readCastTracks } from "../Services/CastApi";
import { loadCastSender } from "../Services/GoogleCast";

const API_ERRORS: Record<string, string> = {
  cast_tools_unavailable: "chromecast.toolsUnavailable",
  cast_download_unavailable: "chromecast.downloadUnavailable",
  cast_format_unavailable: "chromecast.formatUnavailable",
  cast_probe_failed: "chromecast.probeFailed",
  cast_invalid_track: "chromecast.invalidTrack",
  cast_busy: "chromecast.busy",
};

const { t, locale } = useI18n({ useScope: "global" });

const props = defineProps<{ downloadId: string; title: string }>();

const controller = new AbortController();
const { signal } = controller;
const opened = ref(false);
const tracks = shallowRef<CastTracks>();
const audio = ref("");
const subtitle = ref("");
const active = shallowRef<{ playback: CastPlayback; bitmapId: number | null; subtitle: string }>();
const step = ref<"inspect" | "connect" | "prepare" | "send" | "subtitle" | null>(null);
const percent = ref<number | null>(null);
const error = ref<string>();
let sender: Awaited<ReturnType<typeof loadCastSender>> | undefined;

const languages = computed(() => new Intl.DisplayNames(locale.value, { type: "language", fallback: "none" }));
const audioOptions = computed(() => tracks.value?.audio.map(toOption) ?? []);
const subtitleOptions = computed(() => [
  { label: t("chromecast.noSubtitles"), value: "" },
  ...(tracks.value?.subtitles.filter((track) => track.mode !== "unsupported").map(toOption) ?? []),
]);
const selectedSubtitle = computed(() =>
  tracks.value?.subtitles.find((track) => String(track.id) === subtitle.value)
);
const status = computed(() => {
  if (step.value === "prepare" && percent.value !== null) {
    return t("chromecast.percent", { percent: percent.value });
  }
  if (step.value) return t(`chromecast.${step.value}`);

  return active.value ? t("chromecast.sent") : "";
});

function trackLabel(track: CastTrack) {
  const language = track.language?.replaceAll("_", "-");
  let displayLanguage = "";

  if (language && language !== "und") {
    try {
      displayLanguage = languages.value.of(language) ?? language;
    } catch {
      displayLanguage = language;
    }
  }

  return (
    [displayLanguage, track.title].filter(Boolean).join(" · ") ||
    t("chromecast.track", { number: track.id + 1 })
  );
}

function toOption(track: CastTrack) {
  return { label: trackLabel(track), value: String(track.id) };
}

const showError = (reason: unknown, fallback: string) => {
  if (signal.aborted) return;

  error.value = reason instanceof CastApiError ? API_ERRORS[reason.code] ?? fallback : fallback;
};

const toggle = async () => {
  opened.value = !opened.value;

  if (!opened.value || tracks.value || step.value) return;

  error.value = undefined;
  step.value = "inspect";

  try {
    const [available, info] = await Promise.all([loadCastSender(), readCastTracks(props.downloadId, signal)]);

    if (signal.aborted) return;

    sender = available;
    tracks.value = info;

    const initialAudio = info.audio.find((track) => track.isDefault) ?? info.audio[0];

    audio.value = initialAudio === undefined ? "" : String(initialAudio.id);
  } catch (reason) {
    const insecure = reason instanceof Error && reason.message === "insecure";

    showError(reason, insecure ? "chromecast.insecure" : "chromecast.unavailable");
  } finally {
    step.value = null;
  }
};

const send = async () => {
  if (!sender || step.value) return;

  error.value = undefined;
  step.value = "connect";

  const track = selectedSubtitle.value;
  const bitmapId = track?.mode === "bitmap" ? track.id : null;
  const textId = track?.mode === "text" ? track.id : null;

  try {
    const connection = await sender.connect();

    signal.throwIfAborted();
    step.value = "prepare";
    percent.value = null;

    const playback = await prepareCast(
      props.downloadId,
      audio.value === "" ? null : Number(audio.value),
      bitmapId,
      signal,
      (value) => {
        percent.value = value;
      }
    );

    signal.throwIfAborted();
    step.value = "send";
    const loaded = await sender.load(connection, playback, props.title, textId, trackLabel);

    if (loaded) active.value = { playback, bitmapId, subtitle: subtitle.value };
  } catch (reason) {
    const code =
      reason instanceof Error
        ? reason.message
        : typeof reason === "string"
          ? reason
          : (reason as { code?: string } | null)?.code;

    if (code !== "cancel") {
      const fallback =
        code === "no_devices"
          ? "chromecast.noDevices"
          : step.value === "prepare"
            ? "chromecast.prepareFailed"
            : "chromecast.sendFailed";

      showError(reason, fallback);
    }
  } finally {
    step.value = null;
  }
};

const changeSubtitle = async (value: string) => {
  const current = active.value;
  const track = selectedSubtitle.value;

  if (!sender || !current || current.bitmapId !== null || track?.mode === "bitmap" || step.value) return;

  error.value = undefined;
  step.value = "subtitle";

  try {
    await sender.changeSubtitle(current.playback, track?.id ?? null);
    active.value = { ...current, subtitle: value };
  } catch (reason) {
    subtitle.value = current.subtitle;
    showError(reason, "chromecast.subtitleFailed");
  } finally {
    step.value = null;
  }
};

onBeforeUnmount(() => controller.abort());
</script>

<template>
  <div class="cast">
    <Button
      class="catalog-button catalog-button--action"
      type="button"
      variant="outlined"
      size="small"
      :aria-expanded="opened"
      @click="toggle"
    >
      {{ t("chromecast.open") }}
    </Button>

    <div v-if="opened" class="cast__panel">
      <Select
        v-if="audioOptions.length"
        v-model="audio"
        :options="audioOptions"
        :label="t('chromecast.audio')"
        :gutterBottom="false"
        :disabled="step !== null"
      />

      <Select
        v-if="subtitleOptions.length > 1"
        v-model="subtitle"
        :options="subtitleOptions"
        :label="t('chromecast.subtitles')"
        :gutterBottom="false"
        :disabled="step !== null"
        @change="changeSubtitle"
      />

      <p
        v-if="selectedSubtitle?.mode === 'bitmap' || (active && active.bitmapId !== null)"
        class="cast__feedback"
      >
        {{ t("chromecast.bitmapHelp") }}
      </p>

      <p v-if="tracks?.subtitles.some((track) => track.mode === 'unsupported')" class="cast__feedback">
        {{ t("chromecast.unsupportedSubtitles") }}
      </p>

      <Button
        v-if="tracks"
        class="catalog-button catalog-button--action"
        type="button"
        :disabled="step !== null"
        @click="send"
      >
        {{ t("chromecast.play") }}
      </Button>

      <p v-if="status" class="cast__feedback" role="status">{{ status }}</p>

      <p v-if="error" class="cast__feedback" role="alert">{{ t(error) }}</p>
    </div>
  </div>
</template>

<style scoped>
.cast {
  display: contents;
}

.cast__panel {
  display: grid;
  flex-basis: 100%;
  gap: 0.75rem;
  justify-items: start;
  min-width: 0;
  margin-top: 0.65rem;
}

.cast__panel :deep(.select) {
  width: min(100%, 24rem);
}

.cast__feedback {
  margin: 0;
  color: var(--muted);
  font-size: 0.83rem;
}
</style>
