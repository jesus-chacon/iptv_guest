<script setup lang="ts">
import { Button, Select } from "@jcca/share_components/core";
import { computed, onBeforeUnmount, ref, watch } from "vue";
import { useI18n } from "vue-i18n";
import { RouterLink, useRoute, useRouter } from "vue-router";

import type { CatalogFilter, CatalogKind, CatalogPage, CatalogSort } from "../Definitions/Catalog";

import AppTextField from "../Components/AppTextField.vue";
import CatalogLanguage from "../Components/CatalogLanguage.vue";
import CatalogPoster from "../Components/CatalogPoster.vue";
import DownloadsLink from "../Components/DownloadsLink.vue";
import { useCatalogRequest } from "../Modules/CatalogRequest";
import { catalogPageUrl } from "../Services/Catalog";

const KINDS: CatalogKind[] = ["movies", "series"];
const SORTS: CatalogSort[] = ["az", "recent", "rating"];
const SEARCH_DELAY_MS = 250;
const SEARCH_MAX_LENGTH = 150;

const route = useRoute();
const router = useRouter();
const { t, locale } = useI18n({ useScope: "global" });

const searchText = ref(typeof route.query.q === "string" ? route.query.q.slice(0, SEARCH_MAX_LENGTH) : "");
let searchTimer: ReturnType<typeof setTimeout> | undefined;

const filter = computed<CatalogFilter>(() => {
  const { tab, q, category, sort, page } = route.query;
  const pageNumber = typeof page === "string" && /^\d+$/.test(page) ? Number(page) : 1;

  return {
    kind: tab === "series" ? "series" : "movies",
    search: typeof q === "string" ? q.slice(0, SEARCH_MAX_LENGTH).trim() : "",
    category: typeof category === "string" && /^[1-9]\d*$/.test(category) ? category : null,
    sort: sort === "recent" || sort === "rating" ? sort : "az",
    page: Number.isSafeInteger(pageNumber) && pageNumber > 0 ? pageNumber : 1,
  };
});
const pageUrl = computed(() => catalogPageUrl(filter.value));
const { data, state, retry } = useCatalogRequest<CatalogPage>(pageUrl, true);
const categories = computed(() => (data.value?.kind === filter.value.kind ? data.value.categories : []));
const cards = computed(() => {
  const names = new Map(categories.value.map(({ id, name }) => [id, name]));
  const items = data.value?.items ?? [];

  return items.map((item) => ({
    ...item,
    categoryName: item.categoryIds.map((id) => names.get(id)).find(Boolean),
  }));
});
const pageCount = computed(() => (data.value ? Math.ceil(data.value.total / data.value.pageSize) : 0));
const currentPage = computed(() => data.value?.page ?? 1);
const numbers = computed(() => new Intl.NumberFormat(locale.value));
const sortOptions = computed(() => SORTS.map((value) => ({ value, label: t(`catalog.sorts.${value}`) })));

const navigate = (changes: Partial<CatalogFilter>, replace = false) => {
  clearTimeout(searchTimer);

  const search = searchText.value.trim().slice(0, SEARCH_MAX_LENGTH);
  const next = { ...filter.value, page: 1, search, ...changes };
  const query = {
    tab: next.kind,
    q: next.search || undefined,
    category: next.category ?? undefined,
    sort: next.sort === "az" ? undefined : next.sort,
    page: next.page === 1 ? undefined : String(next.page),
  };
  const location = { name: "home", query };

  void (replace ? router.replace(location) : router.push(location));
};

const changeSearch = (value: string) => {
  searchText.value = value;
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => navigate({}, true), SEARCH_DELAY_MS);
};

const changeSort = (sort: CatalogSort) => {
  if (sort !== filter.value.sort) navigate({ sort });
};

const changePage = (page: number) => {
  navigate({ page });
  window.scrollTo({ top: 0 });
};

watch(
  () => filter.value.search,
  (search) => {
    searchText.value = search;
  }
);

onBeforeUnmount(() => clearTimeout(searchTimer));
</script>

<template>
  <div class="catalog">
    <header class="catalog__header">
      <div class="catalog__bar">
        <RouterLink class="catalog__brand" :to="{ name: 'home' }">
          <span class="catalog__brand-mark" aria-hidden="true"></span>
          Señal
        </RouterLink>

        <nav class="catalog__tabs" :aria-label="t('catalog.sections')">
          <Button
            v-for="kind in KINDS"
            :key="kind"
            class="app-button catalog__tab"
            :variant="filter.kind === kind ? 'flat' : 'text'"
            :color="filter.kind === kind ? 'primary' : 'default'"
            size="small"
            :aria-pressed="filter.kind === kind"
            @click="navigate({ kind, category: null })"
          >
            {{ t(`catalog.${kind}`) }}
            <span v-if="data" class="catalog__tab-count">{{ numbers.format(data.counts[kind]) }}</span>
          </Button>

          <DownloadsLink />
        </nav>

        <form class="catalog__search" role="search" @submit.prevent="navigate({}, true)">
          <AppTextField
            :modelValue="searchText"
            type="search"
            :maxLength="SEARCH_MAX_LENGTH"
            :label="t('catalog.search')"
            :placeholder="t('catalog.searchPlaceholder')"
            hideLabel
            @update:modelValue="changeSearch"
          />
        </form>

        <CatalogLanguage />
      </div>
    </header>

    <main class="catalog__layout">
      <aside class="catalog__categories" aria-labelledby="catalog-categories">
        <h2 id="catalog-categories">{{ t("catalog.categories") }}</h2>

        <ul class="catalog__category-list">
          <li>
            <Button
              class="app-button catalog__category"
              variant="text"
              color="default"
              size="small"
              fullWidth
              :aria-pressed="filter.category === null"
              @click="navigate({ category: null })"
            >
              <span>{{ t("catalog.all") }}</span>

              <span v-if="data" class="catalog__category-count">
                {{ numbers.format(data.counts[filter.kind]) }}
              </span>
            </Button>
          </li>

          <li v-for="category in categories" :key="category.id">
            <Button
              class="app-button catalog__category"
              variant="text"
              color="default"
              size="small"
              fullWidth
              :aria-pressed="filter.category === category.id"
              @click="navigate({ category: category.id })"
            >
              <span>{{ category.name }}</span>

              <span class="catalog__category-count">{{ numbers.format(category.count) }}</span>
            </Button>
          </li>
        </ul>
      </aside>

      <section class="catalog__results" :aria-label="t(`catalog.${filter.kind}`)">
        <h1 class="sr-only">{{ t(`catalog.${filter.kind}`) }}</h1>

        <div class="catalog__toolbar">
          <p class="catalog__result-count" role="status">
            <template v-if="state === 'ready' && data">
              <strong>{{ numbers.format(data.total) }}</strong>
              {{ t("catalog.results", data.total) }}
            </template>

            <template v-else-if="state === 'loading'">
              {{ t("catalog.loading") }}
            </template>
          </p>

          <Select
            class="app-select catalog__sort"
            density="compact"
            :modelValue="filter.sort"
            :label="t('catalog.sort')"
            :options="sortOptions"
            :gutterBottom="false"
            @change="changeSort"
          />
        </div>

        <div v-if="state === 'error' || state === 'notFound'" class="catalog-notice" role="alert">
          <p>{{ t("catalog.loadError") }}</p>

          <Button class="app-button" variant="outlined" color="default" size="small" @click="retry">
            {{ t("catalog.retry") }}
          </Button>
        </div>

        <ul v-else-if="state === 'loading'" class="catalog__grid" aria-hidden="true">
          <li v-for="slot in 8" :key="slot" class="catalog__placeholder"></li>
        </ul>

        <p v-else-if="cards.length === 0" class="catalog-notice">{{ t("catalog.empty") }}</p>

        <ul v-else class="catalog__grid">
          <li v-for="item in cards" :key="item.id" class="catalog__item">
            <RouterLink
              class="catalog__card"
              :to="{ name: 'title', params: { kind: filter.kind, id: item.id }, query: route.query }"
            >
              <CatalogPoster :title="item.title" :posterUrl="item.posterUrl" :rating="item.rating" />

              <div class="catalog__meta">
                <span v-if="item.year">{{ item.year }}</span>

                <span v-if="item.categoryName">{{ item.categoryName }}</span>

                <span v-if="filter.kind === 'series'">{{ t("detail.seasonCount", item.seasonCount) }}</span>

                <span v-if="filter.kind === 'series'">{{ t("detail.episodeCount", item.episodeCount) }}</span>
              </div>
            </RouterLink>
          </li>
        </ul>

        <nav
          v-if="state === 'ready' && data && pageCount > 1"
          class="catalog__pagination"
          :aria-label="t('catalog.pagination')"
        >
          <Button
            class="app-button"
            variant="outlined"
            color="default"
            size="small"
            :disabled="currentPage <= 1"
            @click="changePage(currentPage - 1)"
          >
            {{ t("catalog.previous") }}
          </Button>

          <span>{{ t("catalog.page", { page: currentPage, total: pageCount }) }}</span>

          <Button
            class="app-button"
            variant="outlined"
            color="default"
            size="small"
            :disabled="currentPage >= pageCount"
            @click="changePage(currentPage + 1)"
          >
            {{ t("catalog.next") }}
          </Button>
        </nav>
      </section>
    </main>
  </div>
</template>

<style scoped>
.catalog__header {
  position: sticky;
  top: 0;
  z-index: 2;
  border-bottom: 1px solid var(--line);
  background: var(--background);
}

.catalog__bar,
.catalog__layout {
  width: min(100%, 100rem);
  margin-inline: auto;
  padding-inline: clamp(1rem, 2.4vw, 2rem);
}

.catalog__bar {
  display: flex;
  align-items: center;
  gap: 1rem;
  min-height: 4.5rem;
  padding-block: 0.75rem;
}

.catalog__brand {
  display: inline-flex;
  align-items: center;
  gap: 0.55rem;
  color: var(--text);
  font-size: 1.25rem;
  font-weight: 800;
  letter-spacing: -0.035em;
  text-decoration: none;
}

.catalog__brand-mark {
  display: grid;
  width: 2.2rem;
  aspect-ratio: 1;
  place-items: center;
  border-radius: 0.7rem;
  background: var(--accent);
}

.catalog__brand-mark::before {
  width: 0.9rem;
  height: 0.85rem;
  background: linear-gradient(
    to right,
    var(--accent-ink) 0 19%,
    transparent 19% 41%,
    var(--accent-ink) 41% 60%,
    transparent 60% 81%,
    var(--accent-ink) 81% 100%
  );
  clip-path: polygon(0 67%, 35% 67%, 35% 34%, 70% 34%, 70% 0, 100% 0, 100% 100%, 0 100%);
  content: "";
}

.catalog__tabs {
  display: flex;
  gap: 0.25rem;
  padding: 0.25rem;
  border-radius: 0.75rem;
  background: var(--surface);
}

.button.catalog__tab {
  min-height: 2.1rem;
  white-space: nowrap;
}

.catalog__tab-count {
  opacity: 0.8;
  font-size: 0.8rem;
  font-variant-numeric: tabular-nums;
}

.catalog__search {
  position: relative;
  width: min(100%, 21rem);
  margin-left: auto;
}

.catalog__search::before {
  position: absolute;
  top: 0.82rem;
  left: 0.8rem;
  z-index: 1;
  width: 0.64rem;
  height: 0.64rem;
  border: 1.5px solid var(--muted);
  border-radius: 50%;
  content: "";
  pointer-events: none;
}

.catalog__search::after {
  position: absolute;
  top: 1.42rem;
  left: 1.43rem;
  z-index: 1;
  width: 0.32rem;
  height: 1.5px;
  rotate: 45deg;
  background: var(--muted);
  content: "";
  pointer-events: none;
}

.catalog__search :deep(.field__input) {
  padding-inline-start: 2rem;
}

.catalog__layout {
  display: grid;
  grid-template-columns: 13rem minmax(0, 1fr);
  gap: clamp(1rem, 2.3vw, 2rem);
  padding-block: 1.5rem 3rem;
}

.catalog__categories h2 {
  margin: 0 0 0.65rem;
  color: var(--muted);
  font-size: 0.78rem;
  letter-spacing: 0.1em;
  text-transform: uppercase;
}

.catalog__category-list,
.catalog__grid {
  padding: 0;
  margin: 0;
  list-style: none;
}

.button.catalog__category {
  padding-inline: 0.65rem;
  text-align: start;
}

.catalog__category :deep(.button__content),
.catalog__category :deep(.button__label) {
  width: 100%;
}

.catalog__category :deep(.button__label) {
  justify-content: space-between;
  align-items: baseline;
}

.button.catalog__category[aria-pressed="true"] {
  --button-bg: var(--accent-soft);
  --button-bg-hover: var(--accent-soft);
  --button-bg-active: var(--accent-soft);
  --button-text: var(--accent-text);
}

.catalog__category-count {
  flex-shrink: 0;
  font-size: 0.78rem;
  font-variant-numeric: tabular-nums;
}

.catalog__toolbar,
.catalog__pagination {
  display: flex;
  justify-content: space-between;
  align-items: center;
  gap: 0.75rem;
}

.catalog__toolbar {
  margin-bottom: 0.85rem;
}

.catalog__result-count {
  margin: 0;
  color: var(--muted);
  font-size: 0.9rem;
}

.catalog__result-count strong {
  color: var(--text);
}

.catalog__sort.select {
  width: min(60%, 12rem);
  flex-shrink: 0;
}

.catalog__grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(100%, 10.75rem), 1fr));
  gap: 1rem 0.8rem;
}

.catalog__card {
  display: block;
  color: inherit;
  text-decoration: none;
  transition: transform 150ms ease;
}

.catalog__card:hover {
  transform: translateY(-3px);
}

.catalog__meta {
  display: flex;
  flex-wrap: wrap;
  gap: 0.1rem 0.26rem;
  padding: 0.4rem 0.1rem 0;
  color: var(--muted);
  font-size: 0.78rem;
}

.catalog__meta span + span::before {
  margin-right: 0.26rem;
  content: "·";
}

.catalog__placeholder {
  aspect-ratio: 2 / 3;
  border: 1px solid var(--line);
  border-radius: 0.8rem;
  background: var(--surface);
}

.catalog__pagination {
  justify-content: center;
  margin-top: 1.6rem;
  color: var(--muted);
  font-size: 0.9rem;
}

@media (max-width: 51rem) {
  .catalog__bar {
    flex-wrap: wrap;
    gap: 0.6rem;
  }

  .catalog__search {
    order: 5;
    width: 100%;
  }

  .catalog__tabs {
    flex-wrap: wrap;
    margin-left: auto;
  }

  .catalog__layout {
    grid-template-columns: minmax(0, 1fr);
  }

  .catalog__category-list {
    display: flex;
    gap: 0.35rem;
    overflow-x: auto;
    padding: 0.15rem 0.15rem 0.45rem;
  }

  .button.catalog__category {
    width: auto;
    padding-inline: 0.55rem;
    background: var(--surface);
    white-space: nowrap;
  }

  .catalog__grid {
    grid-template-columns: repeat(auto-fill, minmax(min(100%, 9rem), 1fr));
  }
}

@media (max-width: 33rem) {
  .catalog__grid {
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .button.catalog__tab {
    padding-inline: 0.4rem;
    font-size: 0.82rem;
  }

  .catalog__tab-count {
    font-size: 0.7rem;
  }
}

@media (prefers-reduced-motion: reduce) {
  .catalog__card {
    transition: none;
  }
}
</style>
