<script setup lang="ts">
import { useI18n } from "vue-i18n";

import type { BatchDownloadSubmission } from "../Definitions/Downloads";

const { t } = useI18n({ useScope: "global" });

defineProps<{ downloadId: string; title: string; submission?: BatchDownloadSubmission }>();

const emit = defineEmits<{ cancel: [id: string] }>();
</script>

<template>
  <div class="cancel-download">
    <button
      type="button"
      class="catalog-button cancel-download__button"
      :aria-label="t(submission === 'requesting' ? 'downloads.cancelling' : 'downloads.cancelTitle', { title })"
      :disabled="submission === 'requesting'"
      @click="emit('cancel', downloadId)"
    >
      {{ t(submission === "requesting" ? "downloads.cancelling" : "downloads.cancel") }}
    </button>

    <p v-if="submission === 'request_failed'" class="cancel-download__error" role="alert">
      {{ t("downloads.cancelFailed") }}
    </p>
  </div>
</template>

<style scoped>
.cancel-download {
  display: grid;
  gap: 0.35rem;
  justify-items: start;
}

.cancel-download__button {
  color: var(--danger-text);
}

.cancel-download__button:hover:enabled {
  border-color: var(--danger-text);
}

.cancel-download__error {
  margin: 0;
  color: var(--danger-text);
  font-size: 0.83rem;
}
</style>
