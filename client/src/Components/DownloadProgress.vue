<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";

import type { DownloadJob } from "../Definitions/Downloads";

const { t, locale } = useI18n({ useScope: "global" });

const props = defineProps<{ job: Pick<DownloadJob, "bytesDownloaded" | "totalBytes">; label?: string }>();

const formatter = computed(
  () => new Intl.NumberFormat(locale.value, { style: "unit", unit: "megabyte", maximumFractionDigits: 1 })
);
const percent = computed(() => {
  const { bytesDownloaded, totalBytes } = props.job;

  if (!totalBytes || totalBytes <= 0) return null;

  return Math.min(100, Math.floor((100 * bytesDownloaded) / totalBytes));
});
const transfer = computed(() => {
  const { bytesDownloaded, totalBytes } = props.job;
  const downloaded = formatter.value.format(bytesDownloaded / 1_000_000);

  return totalBytes
    ? t("downloads.transferKnown", {
        downloaded,
        total: formatter.value.format(totalBytes / 1_000_000),
      })
    : t("downloads.transferUnknown", { downloaded });
});
</script>

<template>
  <div class="download-progress">
    <div class="download-progress__figures">
      <span>{{ transfer }}</span>

      <strong v-if="percent !== null">{{ t("downloads.progressPercent", { percent }) }}</strong>
    </div>

    <progress
      class="download-bar"
      max="100"
      :value.attr="percent ?? undefined"
      :aria-label="label || t('downloads.progressLabel')"
      :aria-valuetext="percent === null ? transfer : undefined"
    ></progress>
  </div>
</template>

<style scoped>
.download-progress {
  display: grid;
  gap: 0.42rem;
  min-width: 0;
  color: var(--muted);
  font-size: 0.83rem;
  font-variant-numeric: tabular-nums;
}

.download-progress__figures {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0.2rem 0.5rem;
}

.download-progress__figures strong {
  color: var(--accent-text);
}
</style>
