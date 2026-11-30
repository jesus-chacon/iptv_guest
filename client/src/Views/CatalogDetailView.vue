<script setup lang="ts">
import { Button } from "@jcca/share_components/core";
import { computed, watch } from "vue";
import { useI18n } from "vue-i18n";
import { RouterLink, useRoute } from "vue-router";

import type { CatalogDetail, CatalogEpisodeSummary, CatalogSeasonSummary } from "../Definitions/Catalog";

import BatchDownloadControl from "../Components/BatchDownloadControl.vue";
import CatalogLanguage from "../Components/CatalogLanguage.vue";
import CatalogPoster from "../Components/CatalogPoster.vue";
import DownloadControl from "../Components/DownloadControl.vue";
import DownloadsLink from "../Components/DownloadsLink.vue";
import { useCatalogRequest } from "../Modules/CatalogRequest";
import { useDownloadJobs, useSeriesDownloads } from "../Modules/DownloadJobs";

const route = useRoute();
const { t } = useI18n({ useScope: "global" });

const kind = computed(() => (route.params.kind === "series" ? "series" : "movies"));
const detailUrl = computed(() => {
  const { kind: value, id } = route.params;

  if ((value !== "movies" && value !== "series") || typeof id !== "string" || !/^[1-9]\d*$/.test(id)) {
    return null;
  }

  return `/api/catalog/${value}/${id}`;
});
const { data: detail, state: detailState, retry: retryDetail } = useCatalogRequest<CatalogDetail>(detailUrl);
const selectedSeason = computed(() => {
  const seasons = detail.value?.seasons ?? [];
  const requested = route.query.season;
  const match =
    typeof requested === "string" && /^\d+$/.test(requested)
      ? seasons.find(({ number }) => number === Number(requested))
      : undefined;

  return (match ?? seasons.find(({ episodeCount }) => episodeCount > 0) ?? seasons[0])?.number ?? null;
});
const linkedEpisode = computed(() => {
  const { episode, season } = route.query;

  return kind.value === "series" &&
    selectedSeason.value !== null &&
    typeof season === "string" &&
    /^\d+$/.test(season) &&
    Number(season) === selectedSeason.value &&
    typeof episode === "string" &&
    /^[1-9]\d*$/.test(episode)
    ? episode
    : null;
});
const episodeUrl = computed(() =>
  detail.value && kind.value === "series" && selectedSeason.value !== null
    ? `/api/catalog/series/${detail.value.id}/seasons/${selectedSeason.value}`
    : null
);
const {
  data: episodes,
  state: episodeState,
  retry: retryEpisodes,
} = useCatalogRequest<CatalogEpisodeSummary[]>(episodeUrl);
const downloadScope = computed(() => {
  const path = kind.value === "movies" ? detailUrl.value : episodeUrl.value;

  return path?.replace("/api/catalog/", "/api/downloads/") ?? null;
});
const {
  jobs,
  submissions,
  statusUnavailable,
  enqueue,
  refresh: refreshEpisodeJobs,
} = useDownloadJobs(downloadScope);
const seriesDownloadScope = computed(() =>
  kind.value === "series" ? (detailUrl.value?.replace("/api/catalog/", "/api/downloads/") ?? null) : null
);
const {
  progress: seriesProgress,
  submissions: batchSubmissions,
  statusUnavailable: seriesStatusUnavailable,
  enqueue: enqueueBatch,
  refresh: refreshSeriesProgress,
} = useSeriesDownloads(seriesDownloadScope);
const seasonProgress = computed(
  () => seriesProgress.value?.seasons.find(({ number }) => number === selectedSeason.value)?.progress
);
const activeSeasonEpisode = computed(() => {
  const active = seriesProgress.value?.activeEpisode;

  return active?.season === selectedSeason.value ? active : null;
});
const backLink = computed(() => {
  const { q, category, sort, page } = route.query;

  return { name: "home", query: { tab: kind.value, q, category, sort, page } };
});
const kicker = computed(() =>
  [t(`detail.${kind.value}`), ...(detail.value?.categoryNames ?? [])].join(" · ")
);

const seasonTitle = (season: CatalogSeasonSummary) => {
  if (season.title) return season.title;
  if (season.number === 0) return t("detail.specials");

  return t("detail.seasonNumber", { number: season.number });
};

const seasonLink = (season: number) => ({
  name: "title",
  params: route.params,
  query: { ...route.query, season: String(season), episode: undefined },
});

const downloadMovie = (id: string) => enqueue(id, `/api/downloads/movies/${id}`);

const downloadEpisode = async (id: string) => {
  if (!detail.value) return;

  await enqueue(id, `/api/downloads/series/${detail.value.id}/episodes/${id}`);
  refreshSeriesProgress();
};

const downloadBatch = async (season?: number) => {
  await enqueueBatch(season);
  refreshEpisodeJobs();
};

const downloadSeason = () => {
  if (selectedSeason.value !== null) return downloadBatch(selectedSeason.value);
};

watch(
  [linkedEpisode, episodes],
  ([id, items]) => {
    if (!id || !items?.some((episode) => episode.id === id)) return;

    const row = document.getElementById(`episode-${id}`);
    row?.focus({ preventScroll: true });
    row?.scrollIntoView({ block: "center" });
  },
  { flush: "post" }
);
</script>

<template>
  <main class="detail">
    <div class="detail__top">
      <div class="detail__wrap">
        <header class="detail__bar">
          <RouterLink class="detail__back" :to="backLink">
            <span aria-hidden="true">←</span>
            {{ t(`catalog.${kind}`) }}
          </RouterLink>

          <div class="detail__navigation">
            <DownloadsLink />

            <CatalogLanguage />
          </div>
        </header>

        <p v-if="detailState === 'loading'" class="catalog-notice" role="status">{{ t("detail.loading") }}</p>

        <div v-else-if="detailState === 'error'" class="catalog-notice" role="alert">
          <p>{{ t("detail.loadError") }}</p>

          <Button class="app-button" variant="outlined" color="default" size="small" @click="retryDetail">
            {{ t("catalog.retry") }}
          </Button>
        </div>

        <p v-else-if="!detail" class="catalog-notice">{{ t("detail.notFound") }}</p>

        <section v-else class="detail__hero" aria-labelledby="detail-title">
          <CatalogPoster class="detail__poster" :title="detail.title" :posterUrl="detail.posterUrl" eager />

          <div class="detail__copy">
            <p class="detail__kicker">{{ kicker }}</p>

            <h1 id="detail-title">{{ detail.title }}</h1>

            <div class="detail__meta">
              <span v-if="detail.rating !== null" class="detail__rating">
                <span aria-hidden="true">★</span>
                <strong>{{ detail.rating.toFixed(1) }}</strong>
              </span>

              <span v-if="detail.year">{{ detail.year }}</span>

              <span v-if="kind === 'series'">
                {{ t("detail.seasonCount", detail.seasonCount) }} ·
                {{ t("detail.episodeCount", detail.episodeCount) }}
              </span>

              <span v-else-if="detail.durationMinutes">
                {{ t("detail.minutes", { count: detail.durationMinutes }) }}
              </span>
            </div>

            <p v-if="detail.plot" class="detail__plot">{{ detail.plot }}</p>

            <dl
              v-if="detail.director || detail.cast || detail.genre || detail.extension"
              class="detail__facts"
            >
              <template v-if="detail.director">
                <dt>{{ t("detail.director") }}</dt>

                <dd>{{ detail.director }}</dd>
              </template>

              <template v-if="detail.cast">
                <dt>{{ t("detail.cast") }}</dt>

                <dd>{{ detail.cast }}</dd>
              </template>

              <template v-if="detail.genre">
                <dt>{{ t("detail.genre") }}</dt>

                <dd>{{ detail.genre }}</dd>
              </template>

              <template v-if="detail.extension">
                <dt>{{ t("detail.format") }}</dt>

                <dd>{{ detail.extension.toUpperCase() }}</dd>
              </template>
            </dl>

            <DownloadControl
              v-if="kind === 'movies'"
              :key="detail.id"
              class="detail__title-download"
              :title="detail.title"
              :job="jobs.get(detail.id)"
              :submission="submissions[detail.id]"
              :previewPath="`/api/previews/movies/${detail.id}`"
              :extension="detail.extension"
              @enqueue="downloadMovie(detail.id)"
            />

            <BatchDownloadControl
              v-else
              class="detail__title-download"
              scope="series"
              :progress="seriesProgress?.series"
              :active="seriesProgress?.activeEpisode"
              :submission="batchSubmissions.series"
              @enqueue="downloadBatch()"
            />

            <RouterLink class="detail__downloads-link" :to="{ name: 'downloads' }">
              {{ t("downloads.viewDownloads") }} <span aria-hidden="true">→</span>
            </RouterLink>

            <p
              v-if="kind === 'movies' ? statusUnavailable : seriesStatusUnavailable"
              class="detail__download-notice"
              role="status"
            >
              {{ t("downloads.statusUnavailable") }}
            </p>
          </div>
        </section>
      </div>
    </div>

    <section
      v-if="detail && kind === 'series'"
      class="detail__wrap detail__episodes"
      aria-labelledby="episodes-title"
    >
      <div class="detail__episodes-heading">
        <h2 id="episodes-title">{{ t("detail.episodes") }}</h2>

        <nav v-if="detail.seasons.length" class="detail__seasons" :aria-label="t('detail.selectSeason')">
          <RouterLink
            v-for="season in detail.seasons"
            :key="season.number"
            class="detail__season"
            :to="seasonLink(season.number)"
            :ariaCurrentValue="season.number === selectedSeason ? 'true' : 'false'"
          >
            {{ seasonTitle(season) }}
          </RouterLink>
        </nav>

        <BatchDownloadControl
          v-if="selectedSeason !== null"
          class="detail__season-download"
          scope="season"
          :specials="selectedSeason === 0"
          :progress="seasonProgress"
          :active="activeSeasonEpisode"
          :submission="batchSubmissions[selectedSeason]"
          @enqueue="downloadSeason"
        />
      </div>

      <p v-if="statusUnavailable" class="detail__download-notice" role="status">
        {{ t("downloads.statusUnavailable") }}
      </p>

      <p v-if="episodeState === 'loading'" class="catalog-notice" role="status">
        {{ t("detail.loadingEpisodes") }}
      </p>

      <div
        v-else-if="episodeState === 'error' || episodeState === 'notFound'"
        class="catalog-notice"
        role="alert"
      >
        <p>{{ t("detail.episodeError") }}</p>

        <Button class="app-button" variant="outlined" color="default" size="small" @click="retryEpisodes">
          {{ t("catalog.retry") }}
        </Button>
      </div>

      <ul v-else-if="episodes?.length" class="detail__episode-list">
        <li
          v-for="(episode, index) in episodes"
          :id="`episode-${episode.id}`"
          :key="episode.id"
          class="detail__episode"
          :class="{ 'detail__episode--linked': episode.id === linkedEpisode }"
          tabindex="-1"
        >
          <span class="detail__episode-number" aria-hidden="true">{{ episode.number ?? index + 1 }}</span>

          <div class="detail__episode-copy">
            <h3>{{ episode.title || t("detail.episodeNumber", { number: episode.number ?? index + 1 }) }}</h3>

            <p v-if="episode.plot">{{ episode.plot }}</p>
          </div>

          <span v-if="episode.durationMinutes" class="detail__duration">
            {{ t("detail.minutes", { count: episode.durationMinutes }) }}
          </span>

          <DownloadControl
            class="detail__episode-download"
            :title="episode.title || t('detail.episodeNumber', { number: episode.number ?? index + 1 })"
            :job="jobs.get(episode.id)"
            :submission="submissions[episode.id]"
            :previewPath="`/api/previews/series/${detail.id}/episodes/${episode.id}`"
            :extension="episode.extension"
            stacked
            @enqueue="downloadEpisode(episode.id)"
          />
        </li>
      </ul>

      <p v-else class="catalog-notice">{{ t("detail.emptyEpisodes") }}</p>
    </section>
  </main>
</template>

<style scoped>
.detail__wrap {
  width: min(100% - 2rem, 72rem);
  margin-inline: auto;
}

.detail__top {
  border-bottom: 1px solid var(--line);
  background: radial-gradient(ellipse at 12% 0%, #133440 0%, transparent 69%), var(--background);
}

.detail__bar {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 1rem;
  padding-block: 1rem;
}

.detail__back {
  display: inline-flex;
  align-items: center;
  gap: 0.55rem;
  color: var(--muted);
  text-decoration: none;
}

.detail__back:hover {
  color: var(--text);
}

.detail__hero {
  display: grid;
  grid-template-columns: minmax(9rem, 15rem) minmax(0, 1fr);
  align-items: center;
  gap: clamp(1rem, 4vw, 2.5rem);
  padding-block: 0.9rem 2rem;
}

.detail__copy h1 {
  margin: 0.25rem 0 0.5rem;
  color: var(--text);
  font-size: clamp(1.8rem, 5.3vw, 3.9rem);
  font-weight: 800;
  letter-spacing: -0.045em;
  line-height: 1.06;
  overflow-wrap: anywhere;
}

.detail__kicker {
  margin: 0;
  color: var(--accent);
  font-size: 0.78rem;
  font-weight: 700;
  letter-spacing: 0.085em;
  text-transform: uppercase;
}

.detail__meta {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.45rem 0.9rem;
  color: var(--muted);
  font-size: 0.9rem;
}

.detail__rating span {
  margin-right: 0.3rem;
  color: var(--accent);
}

.detail__rating strong {
  color: var(--text);
}

.detail__plot {
  max-width: 69ch;
  margin-block: 1rem 0;
  line-height: 1.6;
}

.detail__facts {
  display: grid;
  grid-template-columns: max-content 1fr;
  gap: 0.4rem 1.1rem;
  margin-block: 1rem 0;
  font-size: 0.9rem;
}

.detail__facts dt {
  color: var(--muted);
}

.detail__facts dd {
  margin: 0;
  overflow-wrap: anywhere;
}

.detail__title-download {
  margin-top: 1.15rem;
}

.detail__download-notice {
  margin: 0.5rem 0;
  color: var(--muted);
  font-size: 0.83rem;
}

.detail__episodes {
  padding-block: 1.8rem 3rem;
}

.detail__episodes-heading {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.65rem 0.95rem;
  margin-bottom: 0.9rem;
}

.detail__episodes-heading h2 {
  margin: 0;
  font-size: 1.32rem;
}

.detail__navigation,
.detail__seasons {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.4rem;
}

.detail__downloads-link {
  display: inline-block;
  margin-top: 0.65rem;
  color: var(--accent-text);
  font-size: 0.85rem;
}

.detail__season {
  display: inline-flex;
  align-items: center;
  min-height: 2.1rem;
  padding: 0.3rem 0.65rem;
  border-radius: 0.55rem;
  background: var(--surface-raised);
  color: var(--text);
  font-size: 0.85rem;
  font-weight: 650;
  overflow-wrap: anywhere;
  text-decoration: none;
}

.detail__season[aria-current="true"] {
  background: var(--accent);
  color: var(--accent-ink);
}

.detail__season-download {
  flex: 1 1 14rem;
}

.detail__episode-list {
  overflow: hidden;
  padding: 0;
  margin: 0;
  border: 1px solid var(--line);
  border-radius: 0.85rem;
  background: var(--surface);
  list-style: none;
}

.detail__episode-list:has(.cast__panel .select__button[aria-expanded="true"]) {
  overflow: visible;
}

.detail__episode {
  display: grid;
  grid-template-columns: 1.9rem minmax(0, 1fr) auto;
  align-items: start;
  gap: 0.8rem;
  padding: 0.85rem 1rem;
}

.detail__episode + .detail__episode {
  border-top: 1px solid var(--line);
}

.detail__episode--linked {
  background: var(--accent-soft);
  outline: 1px solid var(--accent);
  outline-offset: -1px;
}

.detail__episode-number,
.detail__episode-copy p,
.detail__duration {
  color: var(--muted);
}

.detail__episode-number {
  font-size: 1.06rem;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}

.detail__episode-copy h3,
.detail__episode-copy p {
  margin: 0;
  overflow-wrap: anywhere;
}

.detail__episode-copy h3 {
  font-size: 0.96rem;
}

.detail__episode-copy p {
  margin-top: 0.3rem;
  font-size: 0.83rem;
  line-height: 1.4;
}

.detail__duration {
  font-size: 0.83rem;
}

.detail__episode-download {
  grid-column: 2 / -1;
  grid-row: 2;
}

@media (max-width: 38rem) {
  .detail__hero {
    grid-template-columns: minmax(0, 1fr);
    align-items: start;
  }

  .detail__poster {
    width: min(48%, 10rem);
  }

  .detail__episode {
    grid-template-columns: 1.35rem minmax(0, 1fr) auto;
    gap: 0.45rem;
    padding-inline: 0.6rem;
  }
}
</style>
