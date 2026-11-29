<script setup lang="ts">
import { GContainer } from "@jcca/share_components/core";
import { onMounted } from "vue";
import { useI18n } from "vue-i18n";

import CatalogLanguage from "../Components/CatalogLanguage.vue";
import { useHealthStore } from "../Modules/Health";

const { t } = useI18n({ useScope: "global" });

const health = useHealthStore();

onMounted(health.refresh);
</script>

<template>
  <GContainer class="home" :gap="3">
    <CatalogLanguage class="home__language" />

    <h1 class="home__title">IPTV Guest</h1>

    <p class="home__status" role="status">{{ t(`status.${health.status}`) }}</p>
  </GContainer>
</template>

<style scoped>
.home {
  width: min(100% - 2rem, 34rem);
  padding: clamp(1.25rem, 5vw, 2.5rem);
  margin: clamp(2rem, 10vw, 6rem) auto;
  border: 1px solid var(--line);
  border-radius: 0.75rem;
  background: var(--surface);
}

.home__language {
  justify-self: end;
}

.home__title {
  margin: 0;
  font-size: clamp(1.75rem, 5vw, 2.5rem);
  line-height: 1.15;
}

.home__status {
  margin: 0;
  color: var(--muted);
}
</style>
