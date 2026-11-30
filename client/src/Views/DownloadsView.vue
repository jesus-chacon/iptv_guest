<script setup lang="ts">
import { Button } from "@jcca/share_components/core";
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { RouterLink, useRoute } from "vue-router";

import type { DownloadHistoryItem, DownloadQueueItem } from "../Definitions/Downloads";

import BrowserPlaybackControl from "../Components/BrowserPlaybackControl.vue";
import CancelDownloadControl from "../Components/CancelDownloadControl.vue";
import CatalogLanguage from "../Components/CatalogLanguage.vue";
import DownloadMediaLinks from "../Components/DownloadMediaLinks.vue";
import DownloadProgress from "../Components/DownloadProgress.vue";
import DownloadsLink from "../Components/DownloadsLink.vue";
import DownloadVlcLink from "../Components/DownloadVlcLink.vue";
import { useDownloadsOverview } from "../Modules/DownloadJobs";

const route = useRoute();
const { t, n, locale } = useI18n({ useScope: "global" });

const {
  data,
  state,
  retry,
  statusUnavailable,
  submissions,
  retryJob,
  cancellations,
  cancellationFeedback,
  cancelJob,
} = useDownloadsOverview();
const showHistory = computed(() => route.query.tab === "history");
const activeCount = computed(() => (data.value?.pending.length ?? 0) + Number(Boolean(data.value?.active)));
const historyCounts = computed(() => {
  const counts = { completed: 0, failed: 0, cancelled: 0 };

  for (const { result } of data.value?.history ?? []) counts[result.status]++;

  return counts;
});
const cancellationWithoutRow = computed(() =>
  Object.entries(cancellations.value).some(([id, submission]) => {
    if (submission !== "request_failed" || data.value?.active?.id === id) return false;
    if (data.value?.pending.some((item) => item.id === id)) return false;

    const status = data.value?.history.find((item) => item.id === id)?.status;

    return status !== "cancelled" && status !== "completed";
  })
);
const dates = computed(
  () => new Intl.DateTimeFormat(locale.value, { dateStyle: "medium", timeStyle: "short" })
);

const historyAction = ({ id, status, result }: DownloadHistoryItem) => {
  if (submissions.value[id] === "requesting") return "downloads.requesting";
  if (status === "queued") return "downloads.queued";
  if (status === "downloading") return "downloads.downloading";

  return result.status === "cancelled" ? "downloads.redownload" : "catalog.retry";
};

const jobTitle = ({ itemId, media }: DownloadQueueItem) =>
  media.title ||
  t(media.kind === "movie" ? "downloads.movieFallback" : "downloads.episodeFallback", { id: itemId });

const navigateToCatalog = (event: Event, navigate: (event: MouseEvent) => void) => {
  if (event instanceof MouseEvent) navigate(event);
};
</script>

<template>
  <div class="downloads">
    <header class="downloads__header">
      <div class="downloads__wrap downloads__bar">
        <RouterLink class="downloads__brand" :to="{ name: 'home' }">Señal</RouterLink>

        <nav class="downloads__nav" :aria-label="t('catalog.sections')">
          <RouterLink class="downloads__nav-link" :to="{ name: 'home', query: { tab: 'movies' } }">
            {{ t("catalog.movies") }}
          </RouterLink>

          <RouterLink class="downloads__nav-link" :to="{ name: 'home', query: { tab: 'series' } }">
            {{ t("catalog.series") }}
          </RouterLink>

          <DownloadsLink :count="data ? activeCount : null" />
        </nav>

        <CatalogLanguage class="downloads__language" />
      </div>
    </header>

    <main class="downloads__wrap downloads__main">
      <h1>{{ t("downloads.section") }}</h1>

      <ul v-if="data" class="downloads__summary" :aria-label="t('downloads.summary')">
        <li><strong>{{ n(activeCount) }}</strong> {{ t("downloads.summaryQueue") }}</li>

        <li>
          <strong>{{ n(historyCounts.completed) }}</strong>
          {{ t("downloads.summaryCompleted", historyCounts.completed) }}
        </li>

        <li>
          <strong>{{ n(historyCounts.failed) }}</strong>
          {{ t("downloads.summaryFailed", historyCounts.failed) }}
        </li>

        <li v-if="historyCounts.cancelled">
          <strong>{{ n(historyCounts.cancelled) }}</strong>
          {{ t("downloads.summaryCancelled", historyCounts.cancelled) }}
        </li>
      </ul>

      <nav class="downloads__tabs" :aria-label="t('downloads.views')">
        <RouterLink
          class="downloads__tab"
          :to="{ name: 'downloads', query: { tab: 'queue' } }"
          :ariaCurrentValue="showHistory ? 'false' : 'page'"
        >
          {{ t("downloads.queue") }}

          <span v-if="data">{{ n(activeCount) }}</span>
        </RouterLink>

        <RouterLink
          class="downloads__tab"
          :to="{ name: 'downloads', query: { tab: 'history' } }"
          :ariaCurrentValue="showHistory ? 'page' : 'false'"
        >
          {{ t("downloads.history") }}

          <span v-if="data">{{ n(data.history.length) }}</span>
        </RouterLink>
      </nav>

      <div v-if="statusUnavailable" class="catalog-notice downloads__notice" role="alert">
        <p>{{ t("downloads.statusUnavailable") }}</p>

        <Button class="app-button" variant="outlined" color="default" size="small" @click="retry">
          {{ t("catalog.retry") }}
        </Button>
      </div>

      <p v-else-if="state === 'loading' && !data" class="catalog-notice downloads__notice" role="status">
        {{ t("downloads.loading") }}
      </p>

      <p v-if="cancellationFeedback" class="downloads__feedback" role="status">
        {{ t(`downloads.cancellation.${cancellationFeedback}`) }}
      </p>

      <p
        v-if="!showHistory && cancellationWithoutRow"
        class="downloads__feedback downloads__feedback--error"
        role="alert"
      >
        {{ t("downloads.cancelFailed") }}
      </p>

      <template v-if="data">
        <section v-if="showHistory" class="downloads__content" aria-labelledby="downloads-history">
          <h2 id="downloads-history">{{ t("downloads.latestResults") }}</h2>

          <ul v-if="data.history.length" class="downloads__rows">
            <li v-for="entry in data.history" :key="entry.id" class="downloads__row downloads__row--history">
              <div class="downloads__row-body">
                <DownloadMediaLinks :item="entry" />

                <div class="downloads__result">
                  <strong :class="`downloads__result--${entry.result.status}`">
                    {{ t(`downloads.result.${entry.result.status}`) }}
                  </strong>

                  <time v-if="entry.result.finishedAt" :datetime="entry.result.finishedAt">
                    {{ dates.format(new Date(entry.result.finishedAt)) }}
                  </time>

                  <span v-else>{{ t("downloads.unknownDate") }}</span>
                </div>

                <p v-if="entry.result.status === 'failed' && entry.result.error" class="downloads__reason">
                  {{
                    t(
                      entry.result.error === "source_unavailable"
                        ? "downloads.sourceUnavailable"
                        : "downloads.failed"
                    )
                  }}
                </p>

                <p
                  v-if="entry.status === entry.result.status && submissions[entry.id] === 'request_failed'"
                  class="downloads__reason"
                  role="alert"
                >
                  {{ t("downloads.requestFailed") }}
                </p>
              </div>

              <DownloadVlcLink
                v-if="entry.result.status === 'completed' && entry.fileUrl"
                class="downloads__actions"
                :fileUrl="entry.fileUrl"
                compact
              >
                <template #actions>
                  <BrowserPlaybackControl
                    :downloadId="entry.id"
                    :extension="entry.extension"
                    :title="jobTitle(entry)"
                  />
                </template>
              </DownloadVlcLink>

              <Button
                v-else-if="entry.result.status !== 'completed'"
                class="app-button downloads__actions"
                variant="outlined"
                color="default"
                size="small"
                :disabled="entry.status !== entry.result.status || submissions[entry.id] === 'requesting'"
                @click="retryJob(entry)"
              >
                {{ t(historyAction(entry)) }}
              </Button>
            </li>
          </ul>

          <p v-else class="downloads__empty">{{ t("downloads.emptyHistory") }}</p>
        </section>

        <div v-else class="downloads__content">
          <section v-if="data.active" class="downloads__active" aria-labelledby="downloads-active">
            <h2 id="downloads-active">{{ t("downloads.active") }}</h2>

            <DownloadMediaLinks :item="data.active" />

            <DownloadProgress :job="data.active" />

            <CancelDownloadControl
              :downloadId="data.active.id"
              :title="jobTitle(data.active)"
              :submission="cancellations[data.active.id]"
              @cancel="cancelJob"
            />
          </section>

          <section v-if="data.pending.length" aria-labelledby="downloads-pending">
            <div class="downloads__pending-heading">
              <h2 id="downloads-pending">{{ t("downloads.next") }}</h2>

              <span>{{ n(data.pending.length) }} {{ t("downloads.pending", data.pending.length) }}</span>
            </div>

            <ol class="downloads__rows" role="list">
              <li
                v-for="(item, index) in data.pending"
                :key="item.id"
                class="downloads__row downloads__row--pending"
              >
                <div class="downloads__pending-item">
                  <span class="downloads__position" aria-hidden="true">{{ n(index + 1) }}</span>

                  <DownloadMediaLinks :item="item" />
                </div>

                <div class="downloads__queue-actions">
                  <span class="downloads__queued">{{ t("downloads.queued") }}</span>

                  <CancelDownloadControl
                    :downloadId="item.id"
                    :title="jobTitle(item)"
                    :submission="cancellations[item.id]"
                    @cancel="cancelJob"
                  />
                </div>
              </li>
            </ol>
          </section>

          <div v-else-if="!data.active" class="downloads__empty">
            <h2>{{ t("downloads.emptyQueue") }}</h2>

            <RouterLink v-slot="{ href, navigate }" :to="{ name: 'home' }" custom>
              <Button
                class="app-button"
                variant="outlined"
                color="default"
                size="small"
                :href="href"
                @click="navigateToCatalog($event, navigate)"
              >
                {{ t("downloads.goToCatalog") }}
              </Button>
            </RouterLink>
          </div>
        </div>
      </template>
    </main>
  </div>
</template>

<style scoped>
.downloads__header {
  border-bottom: 1px solid var(--line);
}

.downloads__wrap {
  width: min(100% - 2rem, 72rem);
  margin-inline: auto;
}

.downloads__bar,
.downloads__nav,
.downloads__tabs {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.4rem;
}

.downloads__bar {
  min-height: 4.5rem;
  padding-block: 0.65rem;
  gap: 0.65rem 1rem;
}

.downloads__nav {
  padding: 0.25rem;
  border-radius: 0.75rem;
  background: var(--surface);
}

.downloads__brand {
  color: var(--text);
  font-size: 1.25rem;
  font-weight: 800;
  letter-spacing: -0.035em;
  text-decoration: none;
}

.downloads__nav-link,
.downloads__tab {
  display: inline-flex;
  align-items: center;
  gap: 0.45rem;
  min-height: 2.1rem;
  padding: 0.35rem 0.75rem;
  border-radius: 0.5rem;
  color: var(--muted);
  font-weight: 650;
  text-decoration: none;
}

.downloads__nav-link:hover,
.downloads__tab:hover {
  color: var(--accent-text);
}

.downloads__language {
  margin-left: auto;
}

.downloads__main {
  padding-block: 2.25rem 4rem;
}

.downloads__main h1 {
  margin: 0 0 1rem;
  font-size: clamp(1.85rem, 4vw, 2.4rem);
  letter-spacing: -0.035em;
}

.downloads__main h2 {
  margin: 0;
  font-size: 1.13rem;
}

.downloads__summary,
.downloads__rows {
  padding: 0;
  margin: 0;
  list-style: none;
}

.downloads__summary {
  display: flex;
  flex-wrap: wrap;
  gap: 0.5rem 1.25rem;
  padding-bottom: 1.35rem;
  color: var(--muted);
  font-size: 0.9rem;
}

.downloads__summary strong {
  color: var(--text);
  font-variant-numeric: tabular-nums;
}

.downloads__tabs {
  padding-block: 0.9rem 1.25rem;
  border-top: 1px solid var(--line);
}

.downloads__tab[aria-current="page"] {
  background: var(--accent);
  color: var(--accent-ink);
}

.downloads__tab span {
  font-size: 0.8rem;
  font-variant-numeric: tabular-nums;
}

.downloads__notice {
  margin-bottom: 1rem;
}

.downloads__feedback {
  margin: 0 0 1rem;
  color: var(--muted);
}

.downloads__content {
  display: grid;
  gap: 1.2rem;
}

.downloads__active {
  display: grid;
  gap: 0.85rem;
  padding: clamp(0.9rem, 2.8vw, 1.4rem);
  border: 1px solid var(--accent-soft);
  border-radius: 0.7rem;
  background: color-mix(in srgb, var(--accent-soft) 42%, var(--background));
}

.downloads__active h2 {
  color: var(--accent-text);
  font-size: 0.8rem;
  letter-spacing: 0.04em;
  text-transform: uppercase;
}

.downloads__pending-heading,
.downloads__row,
.downloads__pending-item,
.downloads__queue-actions {
  display: flex;
  align-items: center;
  gap: 0.65rem;
}

.downloads__queue-actions {
  flex-wrap: wrap;
}

.downloads__pending-heading,
.downloads__row {
  justify-content: space-between;
}

.downloads__pending-heading {
  padding-block: 0.4rem 0.75rem;
}

.downloads__row {
  padding-block: 0.85rem;
  border-top: 1px solid var(--line);
}

.downloads__row:last-child {
  border-bottom: 1px solid var(--line);
}

.downloads__pending-item,
.downloads__row-body {
  min-width: 0;
}

.downloads__row-body {
  display: grid;
  gap: 0.45rem;
}

.downloads__position {
  display: grid;
  aspect-ratio: 1;
  min-width: 2rem;
  place-items: center;
  border-radius: 0.5rem;
  background: var(--surface-raised);
  color: var(--muted);
  font-size: 0.83rem;
  font-variant-numeric: tabular-nums;
}

.downloads__pending-heading span,
.downloads__queued,
.downloads__reason,
.downloads__result {
  color: var(--muted);
  font-size: 0.83rem;
}

.downloads__queued {
  flex-shrink: 0;
}

.downloads__result {
  display: flex;
  flex-wrap: wrap;
  gap: 0.25rem 0.65rem;
}

.downloads__result--completed {
  color: var(--accent-text);
}

.downloads__result--failed,
.downloads__feedback--error {
  color: var(--danger-text);
}

.downloads__reason {
  margin: 0;
}

.downloads__actions {
  flex-shrink: 0;
  max-width: min(100%, 18rem);
}

.downloads__empty {
  display: grid;
  justify-items: center;
  gap: 0.85rem;
  padding: 2.65rem 1rem;
  border-block: 1px solid var(--line);
  text-align: center;
}

@media (max-width: 38rem) {
  .downloads__nav {
    order: 1;
  }

  .downloads__main {
    padding-top: 1.5rem;
  }

  .downloads__row--history,
  .downloads__row--pending {
    flex-direction: column;
    align-items: flex-start;
  }
}
</style>
