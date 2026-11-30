<script setup lang="ts">
import { Button } from "@jcca/share_components/core";
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, watch } from "vue";
import { useI18n } from "vue-i18n";

import type Hls from "hls.js";
import type { PreviewSession } from "../../../server/src/Definitions/Preview";
import type { CastTrack } from "../Definitions/Cast";

import PlaybackTrackSelect from "./PlaybackTrackSelect.vue";

import { closePreview, openPreview, PreviewApiError, previewPath } from "../Services/Preview";
import { mediaTrackOptions } from "../Utils/MediaTracks";

const API_ERRORS: Record<string, string> = {
  preview_format_unavailable: "preview.formatUnavailable",
  preview_seek_unavailable: "preview.seekUnavailable",
  preview_source_unavailable: "preview.sourceUnavailable",
  preview_probe_failed: "preview.probeFailed",
  preview_tools_unavailable: "chromecast.toolsUnavailable",
  preview_busy: "chromecast.busy",
};

const { t, locale } = useI18n({ useScope: "global" });

const props = defineProps<{ path: string; title: string; canDownload?: boolean }>();

const emit = defineEmits<{ download: [] }>();

const controller = new AbortController();
const { signal } = controller;
const video = ref<HTMLVideoElement | null>(null);
const session = shallowRef<PreviewSession>();
const audio = ref("");
const subtitle = ref("");
const active = shallowRef<{ mode: "mp4" | "hls"; audio: string; bitmap: string }>();
const step = ref<"inspect" | "media" | null>(null);
const error = ref<string>();
const expired = ref(false);
let hls: Hls | undefined;
let pendingPosition: { time: number; play: boolean } | undefined;

const languages = computed(() => new Intl.DisplayNames(locale.value, { type: "language", fallback: "none" }));
const audioOptions = computed(() => trackOptions(session.value?.audio ?? []));
const subtitleOptions = computed(() => [
  { label: t("chromecast.noSubtitles"), value: "" },
  ...trackOptions(session.value?.subtitles.filter((track) => track.mode !== "unsupported") ?? []),
]);
const bitmap = computed(() =>
  session.value?.subtitles.some((track) => track.mode === "bitmap" && String(track.id) === subtitle.value)
    ? subtitle.value
    : ""
);
const canApply = computed(
  () => !active.value || active.value.audio !== audio.value || active.value.bitmap !== bitmap.value
);
const status = computed(() => {
  if (step.value === "inspect") return t("preview.inspect");
  if (step.value === "media") return t("preview.loading");

  return "";
});

function trackOptions(tracks: CastTrack[]) {
  return mediaTrackOptions(tracks, languages.value, {
    number: (number) => t("chromecast.track", { number }),
    original: t("player.trackOriginal"),
    forced: t("player.trackForced"),
    hearingImpaired: t("player.trackHearingImpaired"),
  });
}

const stopPlayback = () => {
  hls?.destroy();
  hls = undefined;

  const element = video.value;

  if (!element) return;

  element.pause();
  element.removeAttribute("src");
  element.load();
};

const inspect = async () => {
  const previous = session.value;

  if (previous) void closePreview(previous.id);

  session.value = undefined;
  active.value = undefined;
  error.value = undefined;
  expired.value = false;
  step.value = "inspect";

  try {
    const opened = await openPreview(props.path, signal);

    if (signal.aborted) {
      void closePreview(opened.id);
      return;
    }

    session.value = opened;
    const initialAudio = opened.audio.find((track) => track.isDefault) ?? opened.audio[0];

    if (!opened.audio.some((track) => String(track.id) === audio.value)) {
      audio.value = initialAudio ? String(initialAudio.id) : "";
    }
    if (!opened.subtitles.some((track) => String(track.id) === subtitle.value)) subtitle.value = "";
  } catch (reason) {
    if (!signal.aborted) {
      error.value = reason instanceof PreviewApiError ? API_ERRORS[reason.code] : undefined;
      error.value ??= "preview.sourceUnavailable";
    }
  } finally {
    step.value = null;
  }
};

const applyTextTrack = () => {
  if (active.value?.mode !== "hls" || active.value.bitmap || bitmap.value) return;

  const label = subtitle.value ? `Track ${subtitle.value}` : null;

  if (hls) {
    const index = hls.subtitleTracks.findIndex((track) => track.name === label);

    if (hls.subtitleTrack !== index) hls.subtitleTrack = index;
  } else if (video.value) {
    for (const track of Array.from(video.value.textTracks)) {
      track.mode = track.label === label ? "showing" : "disabled";
    }
  }
};

const fail = (key: string, sessionExpired = false) => {
  step.value = null;
  error.value = key;
  expired.value = sessionExpired;
  hls?.stopLoad();
};

const play = async (forceHls = false) => {
  const element = video.value;
  const current = session.value;

  if (!current || !element || signal.aborted) return;

  pendingPosition ??= { time: element.currentTime, play: !active.value || !element.paused };
  const mode = current.directMp4 && !bitmap.value && !forceHls ? "mp4" : "hls";
  const path = previewPath(current.id);
  const query = new URLSearchParams();

  if (audio.value) query.set("audio", audio.value);
  if (bitmap.value) query.set("bitmap", bitmap.value);

  stopPlayback();
  active.value = { mode, audio: audio.value, bitmap: bitmap.value };
  step.value = "media";
  error.value = undefined;

  if (mode === "mp4") {
    element.src = `${path}/original.mp4`;
    return;
  }

  try {
    const { default: Player } = await import("hls.js");
    const url = `${path}/watch.m3u8?${query}`;

    if (signal.aborted) return;

    if (Player.isSupported()) {
      const playback = new Player({
        startPosition: pendingPosition?.time ?? 0,
        maxBufferLength: 12,
        maxMaxBufferLength: 18,
        backBufferLength: 30,
      });

      hls = playback;
      playback.on(Player.Events.SUBTITLE_TRACKS_UPDATED, applyTextTrack);
      playback.on(Player.Events.ERROR, (_event, issue) => {
        if (!issue.fatal || hls !== playback || signal.aborted) return;

        const code = issue.response?.code;

        fail(code === 422 ? "preview.seekUnavailable" : "preview.playbackFailed", code === 404);
      });
      playback.loadSource(url);
      playback.attachMedia(element);
    } else if (element.canPlayType("application/vnd.apple.mpegurl")) {
      element.src = url;
    } else {
      fail("preview.browserUnavailable");
    }
  } catch {
    if (!signal.aborted) fail("preview.playbackFailed");
  }
};

const loaded = () => {
  const element = video.value;
  const position = pendingPosition;

  if (!element || !active.value || !position || signal.aborted) return;

  pendingPosition = undefined;
  step.value = null;
  applyTextTrack();

  if (position.time > 0) element.currentTime = Math.min(position.time, element.duration);
  if (position.play) void element.play().catch(() => {});
};

const mediaError = () => {
  if (signal.aborted || !active.value || !video.value?.error || error.value) return;

  if (active.value.mode === "mp4") {
    void play(true);
  } else {
    fail("preview.playbackFailed");
  }
};

const retry = () => {
  if (!session.value || expired.value) {
    const element = video.value;

    if (active.value && element) pendingPosition ??= { time: element.currentTime, play: !element.paused };

    stopPlayback();
    void inspect();
  } else {
    void play(active.value?.mode === "hls");
  }
};

watch(subtitle, applyTextTrack);

onMounted(() => {
  video.value?.textTracks.addEventListener("addtrack", applyTextTrack);
  void inspect();
});

onBeforeUnmount(() => {
  controller.abort();
  video.value?.textTracks.removeEventListener("addtrack", applyTextTrack);
  stopPlayback();

  if (session.value) void closePreview(session.value.id);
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

    <p v-if="session?.subtitles.some((track) => track.mode === 'unsupported')" class="browser-player__note">
      {{ t("preview.unsupportedSubtitles") }}
    </p>

    <Button
      v-if="session && canApply && !error"
      class="app-button browser-player__action"
      type="button"
      :disabled="step !== null"
      @click="play()"
    >
      {{ t(active ? "player.applyTracks" : "player.play") }}
    </Button>

    <p v-if="status" class="browser-player__note" role="status">{{ status }}</p>

    <p v-if="error" class="browser-player__error" role="alert">{{ t(error) }}</p>

    <div v-if="error" class="browser-player__actions">
      <Button class="app-button" variant="outlined" color="default" @click="retry">
        {{ t("catalog.retry") }}
      </Button>

      <Button
        v-if="canDownload"
        class="app-button"
        variant="outlined"
        color="default"
        @click="emit('download')"
      >
        {{ t("downloads.start") }}
      </Button>
    </div>

    <video
      v-show="active"
      ref="video"
      class="browser-player__video"
      :aria-label="title"
      controls
      playsinline
      preload="metadata"
      @loadedmetadata="loaded"
      @error="mediaError"
    />
  </div>
</template>

<style scoped src="./BrowserPlayer.css"></style>
