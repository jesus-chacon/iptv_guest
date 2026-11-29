<script setup lang="ts">
import { computed } from "vue";
import { useI18n } from "vue-i18n";
import { RouterLink } from "vue-router";

import type { DownloadQueueItem } from "../Definitions/Downloads";

const { t } = useI18n({ useScope: "global" });

const props = defineProps<{ item: DownloadQueueItem }>();

const title = computed(() => {
  const { media, itemId } = props.item;

  return media.kind === "movie"
    ? media.title || t("downloads.movieFallback", { id: itemId })
    : media.seriesTitle || t("downloads.seriesFallback", { id: media.seriesId });
});
const titleLink = computed(() => {
  const { media, itemId } = props.item;
  const params =
    media.kind === "movie" ? { kind: "movies", id: itemId } : { kind: "series", id: media.seriesId };

  return { name: "title", params };
});
const seasonLabel = computed(() => {
  const { media } = props.item;

  if (media.kind !== "episode" || media.season === null) return null;

  return (
    media.seasonTitle ||
    (media.season === 0 ? t("detail.specials") : t("detail.seasonNumber", { number: media.season }))
  );
});
const seasonLink = computed(() => {
  const { media } = props.item;

  if (media.kind !== "episode" || media.season === null) return null;

  return { ...titleLink.value, query: { season: String(media.season) } };
});
const episodeLink = computed(() => {
  const location = seasonLink.value;

  return location ? { ...location, query: { ...location.query, episode: props.item.itemId } } : null;
});
const episodeLabel = computed(() => {
  const { media, itemId } = props.item;

  if (media.kind !== "episode") return null;
  if (media.title && media.episodeNumber !== null) {
    return t("downloads.episodeLabel", { number: media.episodeNumber, title: media.title });
  }

  return (
    media.title ||
    (media.episodeNumber === null
      ? t("downloads.episodeFallback", { id: itemId })
      : t("detail.episodeNumber", { number: media.episodeNumber }))
  );
});
</script>

<template>
  <div class="download-media">
    <RouterLink class="download-media__title" :to="titleLink">{{ title }}</RouterLink>

    <div v-if="item.media.kind === 'episode'" class="download-media__meta">
      <template v-if="seasonLink">
        <RouterLink :to="seasonLink">{{ seasonLabel }}</RouterLink>

        <span aria-hidden="true">/</span>
      </template>

      <RouterLink v-if="episodeLink" :to="episodeLink">{{ episodeLabel }}</RouterLink>

      <span v-else>{{ episodeLabel }}</span>
    </div>

    <p v-else class="download-media__meta">{{ t("detail.movies") }} · {{ item.extension.toUpperCase() }}</p>
  </div>
</template>

<style scoped>
.download-media {
  display: grid;
  gap: 0.3rem;
  min-width: 0;
  overflow-wrap: anywhere;
}

.download-media a {
  color: inherit;
  text-decoration: none;
}

.download-media a:hover {
  color: var(--accent-text);
  text-decoration: underline;
}

.download-media__title {
  justify-self: start;
  font-weight: 700;
}

.download-media__meta {
  display: flex;
  flex-wrap: wrap;
  align-items: baseline;
  gap: 0.15rem 0.45rem;
  margin: 0;
  color: var(--muted);
  font-size: 0.87rem;
}
</style>
