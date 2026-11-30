<script setup lang="ts">
import { Button } from "@jcca/share_components/core";
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from "vue";
import { useI18n } from "vue-i18n";

import type { CastPlayback, CastTrack, CastTracks } from "../Definitions/Cast";

import PlaybackTrackSelect from "./PlaybackTrackSelect.vue";

import { CastApiError, prepareCast, readCastTracks } from "../Services/CastApi";
import { mediaTrackOptions } from "../Utils/MediaTracks";

interface Selection {
  audioId: number | null;
  bitmapId: number | null;
}

const API_ERRORS: Record<string, string> = {
  cast_tools_unavailable: "chromecast.toolsUnavailable",
  cast_download_unavailable: "chromecast.downloadUnavailable",
  cast_probe_failed: "chromecast.probeFailed",
  cast_busy: "chromecast.busy",
};

const { t, locale } = useI18n({ useScope: "global" });

const props = defineProps<{ downloadId: string; extension: string; title: string }>();

const controller = new AbortController();
const { signal } = controller;
const video = ref<HTMLVideoElement | null>(null);
const tracks = shallowRef<CastTracks>();
const active = shallowRef<{ playback: CastPlayback; selection: Selection; preferOriginal: boolean }>();
const audio = ref("");
const subtitle = ref("");
const step = ref<"inspect" | "prepare" | null>(null);
const percent = ref<number | null>(null);
const error = ref<string>();
let resume: { time: number; play: boolean } | undefined;

const languages = computed(() => new Intl.DisplayNames(locale.value, { type: "language", fallback: "none" }));
const audioOptions = computed(() => trackOptions(tracks.value?.audio ?? []));
const subtitleOptions = computed(() => [
  { label: t("chromecast.noSubtitles"), value: "" },
  ...trackOptions(tracks.value?.subtitles.filter((track) => track.mode !== "unsupported") ?? []),
]);
const selection = computed<Selection>(() => ({
  audioId: audio.value === "" ? null : Number(audio.value),
  bitmapId:
    tracks.value?.subtitles.find((track) => track.mode === "bitmap" && String(track.id) === subtitle.value)
      ?.id ?? null,
}));
const canApply = computed(
  () =>
    !active.value ||
    active.value.selection.audioId !== selection.value.audioId ||
    active.value.selection.bitmapId !== selection.value.bitmapId
);
const status = computed(() => {
  if (step.value === "inspect") return t("chromecast.inspect");
  if (step.value !== "prepare") return "";

  return percent.value === null
    ? t("chromecast.prepare")
    : t("chromecast.percent", { percent: percent.value });
});

function trackOptions(items: CastTrack[]) {
  return mediaTrackOptions(items, languages.value, {
    number: (number) => t("chromecast.track", { number }),
    original: t("player.trackOriginal"),
    forced: t("player.trackForced"),
    hearingImpaired: t("player.trackHearingImpaired"),
  });
}

const showError = (reason: unknown, fallback: string) => {
  if (signal.aborted) return;

  error.value = reason instanceof CastApiError ? (API_ERRORS[reason.code] ?? fallback) : fallback;
};

const inspect = async () => {
  step.value = "inspect";
  error.value = undefined;

  try {
    const info = await readCastTracks(props.downloadId, signal);

    signal.throwIfAborted();
    tracks.value = info;
    const initialAudio = info.audio.find((track) => track.isDefault) ?? info.audio[0];

    audio.value = initialAudio === undefined ? "" : String(initialAudio.id);
  } catch (reason) {
    showError(reason, "chromecast.probeFailed");
  } finally {
    step.value = null;
  }
};

const play = async (selected = selection.value, fallback = false) => {
  if (step.value || !tracks.value) return;

  const previous = active.value;
  const preferOriginal =
    !fallback && props.extension === "mp4" && tracks.value.audio.length <= 1 && selected.bitmapId === null;

  step.value = "prepare";
  percent.value = null;
  error.value = undefined;

  try {
    const playback = await prepareCast(
      props.downloadId,
      selected.audioId,
      selected.bitmapId,
      signal,
      (progress) => {
        percent.value = progress;
      },
      { preferOriginal }
    );

    signal.throwIfAborted();
    const sameSource = previous?.playback.videoUrl === playback.videoUrl;

    if (fallback && sameSource) {
      error.value = "player.playbackFailed";
      return;
    }

    resume ??= { time: video.value?.currentTime ?? 0, play: !video.value || !video.value.paused };
    active.value = { playback, selection: selected, preferOriginal };

    if (sameSource) video.value?.load();
  } catch (reason) {
    showError(reason, "chromecast.prepareFailed");
  } finally {
    step.value = null;
  }
};

const applyTextTrack = () => {
  if (!video.value || selection.value.bitmapId !== active.value?.selection.bitmapId) return;

  for (const track of video.value.querySelectorAll("track")) {
    track.track.mode = track.dataset.trackId === subtitle.value ? "showing" : "disabled";
  }
};

const onMetadata = () => {
  const element = video.value;
  const position = resume;

  if (!element) return;

  if (element.videoWidth === 0) {
    handlePlaybackFailure(true);
    return;
  }

  applyTextTrack();
  resume = undefined;

  if (!position) return;

  if (position.time > 0) element.currentTime = Math.min(position.time, element.duration);
  if (position.play) void element.play().catch(() => {});
};

const handlePlaybackFailure = (canRetry: boolean) => {
  const current = active.value;

  if (!current || step.value || signal.aborted) return;

  if (current.preferOriginal && canRetry) {
    void play(current.selection, true);
  } else {
    error.value = "player.playbackFailed";
  }
};

const onVideoError = () => {
  const code = video.value?.error?.code;

  handlePlaybackFailure(
    code === MediaError.MEDIA_ERR_DECODE || code === MediaError.MEDIA_ERR_SRC_NOT_SUPPORTED
  );
};

watch([active, subtitle], applyTextTrack, { flush: "post" });
watch(video, (element, _previous, onCleanup) => {
  if (!element) return;

  const syncSubtitle = () => {
    if (resume || element.readyState < element.HAVE_METADATA) return;
    if (active.value?.selection.bitmapId !== null || selection.value.bitmapId !== null) return;

    const captions = Array.from(element.querySelectorAll("track"));
    const showing = captions.find((track) => track.track.mode === "showing");

    subtitle.value = showing?.dataset.trackId ?? "";
  };

  element.textTracks.addEventListener("change", syncSubtitle);
  onCleanup(() => element.textTracks.removeEventListener("change", syncSubtitle));
});

onMounted(inspect);
onBeforeUnmount(() => {
  controller.abort();

  if (video.value) {
    video.value.pause();
    video.value.removeAttribute("src");
    video.value.load();
  }
});
</script>

<template>
  <div class="browser-player">
    <div v-if="audioOptions.length || subtitleOptions.length > 1" class="browser-player__tracks">
      <PlaybackTrackSelect
        v-if="audioOptions.length"
        v-model="audio"
        :options="audioOptions"
        :label="t('chromecast.audio')"
        :disabled="step !== null"
      />

      <PlaybackTrackSelect
        v-if="subtitleOptions.length > 1"
        v-model="subtitle"
        :options="subtitleOptions"
        :label="t('chromecast.subtitles')"
        :disabled="step !== null"
      />
    </div>

    <p v-if="tracks?.subtitles.some((track) => track.mode === 'unsupported')" class="browser-player__note">
      {{ t("chromecast.unsupportedSubtitles") }}
    </p>

    <Button
      v-if="tracks && canApply"
      class="app-button browser-player__action"
      type="button"
      :disabled="step !== null"
      @click="play()"
    >
      {{ t(active ? "player.applyTracks" : "player.play") }}
    </Button>

    <p v-if="status" class="browser-player__note" role="status">{{ status }}</p>

    <p v-if="error" class="browser-player__error" role="alert">{{ t(error) }}</p>

    <Button
      v-if="error && !step && (!canApply || !tracks)"
      class="app-button browser-player__action"
      type="button"
      variant="outlined"
      color="default"
      @click="tracks ? play() : inspect()"
    >
      {{ t("catalog.retry") }}
    </Button>

    <video
      v-if="active"
      ref="video"
      class="browser-player__video"
      :src="active.playback.videoUrl"
      :aria-label="title"
      controls
      playsinline
      preload="metadata"
      @loadedmetadata="onMetadata"
      @error="onVideoError"
    >
      <track
        v-for="track in active.playback.subtitles"
        :key="track.id"
        :data-track-id="track.id"
        kind="subtitles"
        :src="track.url"
        :srclang="track.language?.replaceAll('_', '-') || 'und'"
        :label="subtitleOptions.find((option) => option.value === String(track.id))?.label"
      />
    </video>
  </div>
</template>

<style scoped src="./BrowserPlayer.css"></style>
