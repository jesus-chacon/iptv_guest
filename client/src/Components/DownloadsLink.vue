<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { RouterLink } from "vue-router";

import { useDownloadCount } from "../Modules/DownloadJobs";

const { t, n } = useI18n({ useScope: "global" });

const props = defineProps<{ count?: number | null }>();

const remoteCount = useDownloadCount(computed(() => props.count === undefined));
const activeCount = computed(() => props.count ?? remoteCount.value);
</script>

<template>
  <RouterLink
    class="downloads-link"
    :to="{ name: 'downloads' }"
    :aria-label="activeCount ? t('downloads.sectionCount', { count: n(activeCount) }) : undefined"
  >
    {{ t("downloads.section") }}

    <span v-if="activeCount" class="downloads-link__count" aria-hidden="true">{{ n(activeCount) }}</span>
  </RouterLink>
</template>

<style scoped>
.downloads-link {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  min-height: 2.1rem;
  padding: 0.35rem 0.75rem;
  border-radius: 0.5rem;
  color: var(--muted);
  font-weight: 650;
  text-decoration: none;
  white-space: nowrap;
}

.downloads-link:hover {
  color: var(--accent-text);
}

.downloads-link[aria-current="page"] {
  background: var(--accent);
  color: var(--accent-ink);
}

.downloads-link__count {
  font-size: 0.8rem;
  font-variant-numeric: tabular-nums;
}
</style>
