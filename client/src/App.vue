<script setup lang="ts">
import { watch } from "vue";
import { useI18n } from "vue-i18n";
import { RouterView } from "vue-router";

const { locale } = useI18n({ useScope: "global" });

watch(
  locale,
  (language) => {
    document.documentElement.lang = language;
  },
  { immediate: true }
);
</script>

<template>
  <RouterView />
</template>

<style>
:root {
  --background: #101113;
  --surface: #191a1e;
  --surface-raised: #24252a;
  --line: #303137;
  --text: #f1f1f4;
  --muted: #a9abb3;
  --accent: #ffa238;
  --accent-ink: #211303;
  --accent-text: #ffc57f;
  --accent-soft: #362516;
  --danger-text: #ff9ba3;

  color-scheme: dark;
}

*,
*::before,
*::after {
  box-sizing: border-box;
}

body {
  min-width: 18rem;
  margin: 0;
  background: var(--background);
  color: var(--text);
  font-family: Inter, system-ui, sans-serif;
}

button,
input,
select {
  font: inherit;
}

:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 3px;
}

.catalog-notice {
  padding: 1.35rem;
  margin: 0;
  border: 1px solid var(--line);
  border-radius: 0.8rem;
  background: var(--surface);
  color: var(--muted);
}

.catalog-notice p {
  margin: 0 0 0.8rem;
}

.catalog-button {
  min-height: 2.35rem;
  padding: 0.4rem 0.8rem;
  border: 1px solid var(--line);
  border-radius: 0.55rem;
  background: var(--surface);
  color: var(--text);
  font-size: 0.86rem;
  cursor: pointer;
}

.catalog-button:hover:enabled {
  border-color: var(--accent);
}

.catalog-button:disabled {
  opacity: 0.5;
  cursor: default;
}

.catalog-button.catalog-button--action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-height: 2.5rem;
  max-width: 100%;
  padding: 0.45rem 0.8rem;
  border: 1px solid color-mix(in srgb, var(--muted) 60%, var(--line));
  border-radius: 0.55rem;
  background: var(--surface-raised);
  color: var(--text);
  font-size: 0.86rem;
  font-weight: 650;
  line-height: 1.3;
  text-align: center;
  text-decoration: none;
}

.catalog-button.catalog-button--action:not(:disabled):hover {
  border-color: var(--accent);
  background: var(--accent-soft);
}

.catalog-button.catalog-button--primary {
  border-color: var(--accent);
  background: var(--accent);
  color: var(--accent-ink);
}

.catalog-button.catalog-button--primary:not(:disabled):hover {
  background: var(--accent-text);
}

.download-bar {
  display: block;
  width: 100%;
  height: 0.4rem;
  border: 0;
  border-radius: 1rem;
  accent-color: var(--accent);
  overflow: hidden;
}

.download-bar[value] {
  appearance: none;
  background: var(--surface-raised);
}

.download-bar[value]::-webkit-progress-bar {
  background: var(--surface-raised);
}

.download-bar[value]::-webkit-progress-value {
  background: var(--accent);
}

.download-bar[value]::-moz-progress-bar {
  background: var(--accent);
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  padding: 0;
  margin: -1px;
  clip-path: inset(50%);
  white-space: nowrap;
}
</style>
