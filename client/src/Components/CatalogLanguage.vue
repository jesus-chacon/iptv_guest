<script setup lang="ts">
import { Select } from "@jcca/share_components/core";
import { useI18n } from "vue-i18n";

const LANGUAGES = [
  { label: "ES", value: "es" },
  { label: "EN", value: "en" },
];

const { t, locale } = useI18n({ useScope: "global" });
</script>

<template>
  <Select
    v-model="locale"
    class="app-select catalog-language"
    density="compact"
    :label="t('language')"
    :options="LANGUAGES"
    :gutterBottom="false"
  />
</template>

<style scoped>
.catalog-language.select {
  width: 4.75rem;
  flex-shrink: 0;
}
</style>
