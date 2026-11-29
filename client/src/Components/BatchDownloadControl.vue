<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";

import type { BatchDownloadSubmission, DownloadJob, EpisodeDownloadProgress } from "../Definitions/Downloads";

const { t } = useI18n({ useScope: "global" });

const props = defineProps<{
  scope: "series" | "season";
  specials?: boolean;
  progress?: EpisodeDownloadProgress;
  active?: Pick<DownloadJob, "bytesDownloaded" | "totalBytes"> | null;
  submission?: BatchDownloadSubmission;
}>();

const emit = defineEmits<{ enqueue: [] }>();

const queueable = computed(() => {
  const progress = props.progress;

  return progress ? progress.notQueued + progress.failed + progress.cancelled : 0;
});
const actionLabel = computed(() => {
  if (props.scope === "series") return t("downloads.downloadSeries");

  return t(props.specials ? "downloads.downloadSpecials" : "downloads.downloadSeason");
});
const queueableLabel = computed(() => {
  if (!props.progress) return "";

  const { notQueued, failed, cancelled } = props.progress;
  const retryable = failed + cancelled;

  return [
    notQueued ? t("downloads.batchNew", notQueued) : "",
    retryable ? t("downloads.batchRetry", retryable) : "",
  ]
    .filter(Boolean)
    .join(" · ");
});
const percent = computed(() => {
  const { progress, active } = props;

  if (!progress?.total) return 0;

  const fraction = active?.totalBytes ? Math.min(1, active.bytesDownloaded / active.totalBytes) : 0;

  return Math.floor((100 * (progress.completed + fraction)) / progress.total);
});
const counts = computed(() => {
  if (!props.progress) return "";

  const { downloading, queued, failed, cancelled, unavailable } = props.progress;

  return [
    downloading ? t("downloads.batchDownloading", downloading) : "",
    queued ? t("downloads.batchQueued", queued) : "",
    failed ? t("downloads.batchFailed", failed) : "",
    cancelled ? t("downloads.batchCancelled", cancelled) : "",
    unavailable ? t("downloads.batchUnavailable", unavailable) : "",
  ]
    .filter(Boolean)
    .join(" · ");
});
</script>

<template>
  <div class="batch-download">
    <button
      type="button"
      class="catalog-button batch-download__button"
      :class="{ 'batch-download__button--primary': scope === 'series' }"
      :disabled="!queueable || submission === 'requesting'"
      @click="emit('enqueue')"
    >
      <template v-if="submission === 'requesting'">{{ t("downloads.requesting") }}</template>

      <template v-else>
        {{ actionLabel }}
        <span v-if="queueableLabel">({{ queueableLabel }})</span>
      </template>
    </button>

    <div v-if="progress" class="batch-download__progress">
      <p role="status">
        {{ t("downloads.batchProgress", { completed: progress.completed, total: progress.total }) }}

        <span aria-hidden="true">· {{ t("downloads.progressPercent", { percent }) }}</span>
      </p>

      <progress
        v-if="progress.total"
        class="download-bar"
        max="100"
        :value="percent"
        :aria-label="actionLabel"
      ></progress>

      <p v-if="counts">{{ counts }}</p>
    </div>

    <p v-if="submission === 'request_failed'" class="batch-download__progress" role="alert">
      {{ t("downloads.requestFailed") }}
    </p>
  </div>
</template>

<style scoped>
.batch-download {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 0.35rem;
}

.batch-download__button--primary:enabled {
  border-color: var(--accent);
  background: var(--accent);
  color: var(--accent-ink);
}

.batch-download__progress {
  display: grid;
  gap: 0.4rem;
  width: min(100%, 20rem);
  margin: 0;
  color: var(--muted);
  font-size: 0.83rem;
}

.batch-download__progress p {
  margin: 0;
}
</style>
