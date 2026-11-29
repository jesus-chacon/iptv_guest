<script setup lang="ts">
import { computed, ref, watch } from "vue";
import { useI18n } from "vue-i18n";

const { t } = useI18n({ useScope: "global" });

const props = defineProps<{
  title: string;
  posterUrl: string | null;
  rating?: number | null;
  eager?: boolean;
}>();

const imageFailed = ref(false);

const visiblePoster = computed(() => !!props.posterUrl && !imageFailed.value);
const hue = computed(
  () => [...props.title].reduce((sum, character) => sum + character.charCodeAt(0), 0) % 360
);

watch(
  () => props.posterUrl,
  () => {
    imageFailed.value = false;
  }
);
</script>

<template>
  <div class="catalog-poster" :style="{ '--poster-hue': hue }">
    <img
      v-if="visiblePoster && posterUrl"
      class="catalog-poster__image"
      :src="posterUrl"
      :loading="eager ? 'eager' : 'lazy'"
      alt=""
      referrerpolicy="no-referrer"
      @error="imageFailed = true"
    />

    <span
      v-if="rating !== null && rating !== undefined"
      class="catalog-poster__rating"
      :aria-label="t('catalog.ratingValue', { rating })"
    >
      <span class="catalog-poster__star" aria-hidden="true">★</span>
      {{ rating.toFixed(1) }}
    </span>

    <span class="catalog-poster__title">{{ title }}</span>
  </div>
</template>

<style scoped>
.catalog-poster {
  position: relative;
  isolation: isolate;
  display: grid;
  aspect-ratio: 2 / 3;
  overflow: hidden;
  border: 1px solid var(--line);
  border-radius: 0.8rem;
  background: linear-gradient(
    160deg,
    hsl(var(--poster-hue) 62% 32%),
    hsl(var(--poster-hue) 43% 13%) 74%,
    hsl(var(--poster-hue) 34% 9%)
  );
}

.catalog-poster::after {
  position: absolute;
  inset: 60% 0 0;
  z-index: -1;
  background: linear-gradient(transparent, rgb(0 0 0 / 88%));
  content: "";
}

.catalog-poster__image {
  position: absolute;
  inset: 0;
  z-index: -2;
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.catalog-poster__rating {
  position: absolute;
  top: 0.55rem;
  right: 0.55rem;
  padding: 0.15rem 0.45rem;
  border-radius: 0.4rem;
  background: rgb(10 11 13 / 86%);
  color: var(--text);
  font-size: 0.78rem;
  font-weight: 700;
}

.catalog-poster__star {
  color: var(--accent);
}

.catalog-poster__title {
  display: -webkit-box;
  align-self: end;
  overflow: hidden;
  padding: 0.9rem 0.75rem;
  color: var(--text);
  font-size: clamp(0.9rem, 1.5vw, 1.16rem);
  font-weight: 750;
  line-height: 1.25;
  -webkit-box-orient: vertical;
  -webkit-line-clamp: 3;
}
</style>
