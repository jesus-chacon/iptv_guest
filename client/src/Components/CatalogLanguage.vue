<script setup lang="ts">
import { useI18n } from "vue-i18n";

const { t, locale } = useI18n({ useScope: "global" });
</script>

<template>
  <select v-model="locale" class="catalog-language" :aria-label="t('language')">
    <option value="es" lang="es">ES</option>

    <option value="en" lang="en">EN</option>
  </select>
</template>

<style scoped>
.catalog-language {
  min-height: 2.5rem;
  padding: 0.4rem;
  border: 1px solid var(--line);
  border-radius: 0.55rem;
  background: var(--surface);
  color: var(--muted);
}
</style>
