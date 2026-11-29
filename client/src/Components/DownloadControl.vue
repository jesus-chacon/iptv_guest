<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";

import type { DownloadJob, DownloadSubmission } from "../Definitions/Downloads";

import CastControl from "./CastControl.vue";
import DownloadProgress from "./DownloadProgress.vue";
import DownloadVlcLink from "./DownloadVlcLink.vue";

const { t } = useI18n({ useScope: "global" });

const props = defineProps<{
  title: string;
  job?: DownloadJob;
  submission?: DownloadSubmission;
  stacked?: boolean;
}>();

const emit = defineEmits<{ enqueue: [] }>();

const failure = computed(() => {
  if (props.submission === "request_failed") return "downloads.requestFailed";
  if (props.submission === "format_unavailable") return "downloads.formatUnavailable";
  if (props.job?.status !== "failed") return null;

  return props.job.error === "source_unavailable" ? "downloads.sourceUnavailable" : "downloads.failed";
});
const actionLabel = computed(() => {
  if (props.submission === "requesting") return "downloads.requesting";
  if (props.job?.status === "cancelled") return "downloads.redownload";

  return failure.value ? "catalog.retry" : "downloads.start";
});
const actionTitle = computed(() => {
  if (props.job?.status === "cancelled") return "downloads.redownloadTitle";

  return failure.value ? "downloads.retryTitle" : "downloads.downloadTitle";
});
</script>

<template>
  <div class="download" :class="{ 'download--stacked': stacked }">
    <div v-if="job?.fileUrl" class="download__ready">
      <p class="download__status download__status--completed">{{ t("downloads.result.completed") }}</p>

      <DownloadVlcLink class="download__vlc" :fileUrl="job.fileUrl" :stacked="stacked">
        <template #actions>
          <CastControl
            v-if="job.extension === 'mp4' || job.extension === 'mkv'"
            :key="job.id"
            :downloadId="job.id"
            :title="title"
          />
        </template>
      </DownloadVlcLink>
    </div>

    <p v-else-if="job?.status === 'queued'" class="download__status" role="status">
      {{ t("downloads.queued") }}
    </p>

    <div v-else-if="job?.status === 'downloading'" class="download__active">
      <p class="download__status">{{ t("downloads.downloading") }}</p>

      <DownloadProgress :job="job" :label="t('downloads.progressTitle', { title })" />
    </div>

    <template v-else>
      <button
        type="button"
        class="catalog-button"
        :aria-label="t(actionTitle, { title })"
        :disabled="submission === 'requesting'"
        @click="emit('enqueue')"
      >
        {{ t(actionLabel) }}
      </button>

      <p v-if="failure && submission !== 'requesting'" class="download__status" role="alert">
        {{ t(failure) }}
      </p>

      <p v-else-if="job?.status === 'cancelled' && submission !== 'requesting'" class="download__status">
        {{ t("downloads.result.cancelled") }}
      </p>
    </template>
  </div>
</template>

<style scoped>
.download {
  min-width: 0;
}

.download__ready {
  display: flex;
  flex-wrap: wrap;
  align-items: end;
  gap: 0.5rem;
}

.download__ready .download__status {
  flex-basis: 100%;
}

.download__vlc {
  flex: 1 1 19rem;
}

.download__active {
  display: grid;
  gap: 0.3rem;
  max-width: 20rem;
}

.download--stacked .download__ready {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
}

.download--stacked .download__active {
  max-width: none;
}

.download__status {
  margin: 0;
  color: var(--muted);
  font-size: 0.83rem;
}

.download__status--completed {
  color: var(--accent-text);
}

button + .download__status {
  margin-top: 0.35rem;
}
</style>
