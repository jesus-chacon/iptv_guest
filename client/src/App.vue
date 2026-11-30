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

.select.app-select,
.textfield.app-text-field {
  --input-bg: var(--surface-raised);
  --input-border-color: color-mix(in srgb, var(--muted) 42%, var(--line));
  --input-border-focus-color: var(--accent);
  --input-border-radius: 0.65rem;
  --input-color: var(--text);
  --input-font-height: 1.3;
  --input-font-size: 1rem;
  --input-padding-x: 0.9rem;

  min-width: 0;
}

.select.app-select {
  --input-height: 3rem;
  --grey-dark: var(--input-border-color);
  --space-10: 2.3rem;
}

.textfield.app-text-field {
  --input-height: 2.5rem;
  --input-font-size: 0.9rem;
  --input-padding-y: 0.4rem;
  --grey-darker: var(--muted);
  --grey-light: var(--muted);
}

.textfield.app-text-field .field__control:focus-within {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.textfield.app-text-field .field__input::placeholder {
  opacity: 1;
}

.select.app-select.select--compact {
  --input-font-size: 0.88rem;
  --input-height-compact: 2.5rem;
  --input-padding-x: 0.65rem;
  --space-10: 2rem;
}

.select.app-select .select__label {
  margin: 0 0 0.45rem;
  color: var(--muted);
  font-size: 0.88rem;
  font-weight: 650;
  line-height: 1.3;
}

.select.app-select .select__button:enabled:hover {
  border-color: var(--accent);
}

.select.app-select .select__button:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
}

.select.app-select .select__button-label {
  min-width: 0;
  overflow: hidden;
  text-align: start;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.select.app-select .select__icon {
  right: 0.75rem;
  color: var(--muted);
  font: inherit;
}

.select.app-select .select__menu {
  max-height: min(15rem, 50dvh);
  padding: 0.25rem;
  margin: 0.35rem 0 0;
  background: var(--surface-raised);
  color: var(--text);
  list-style: none;
}

.select.app-select .select__option {
  min-height: 2.5rem;
  padding: 0.45rem 0.6rem;
  gap: 0.5rem;
  font-size: var(--input-font-size);
  line-height: 1.35;
  overflow-wrap: anywhere;
}

.select.app-select .select__option--selected {
  color: var(--accent-text);
}

.select.app-select .select__option:is(:hover, .select__option--highlighted) {
  background: var(--accent-soft);
  box-shadow: inset 0 0 0 1px var(--accent);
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

.button.app-button {
  --button-radius: 0.55rem;
  --button-font-size: 0.86rem;
  --button-line-height: 1.3;
  --button-padding-x: 0.8rem;
  --button-padding-y: 0.4rem;

  min-height: 2.5rem;
  height: auto;
  font-weight: 650;
  text-align: center;
  overflow-wrap: anywhere;
}

.button.app-button.button--color-primary {
  --button-base-color: var(--accent);
  --button-bg: var(--accent);
  --button-bg-hover: var(--accent-text);
  --button-bg-active: var(--accent-text);
  --button-text: var(--accent-ink);
  --button-border-color: var(--accent);
}

.button.app-button.button--color-default {
  --button-base-color: var(--text);
  --button-bg: var(--surface-raised);
  --button-bg-hover: var(--accent-soft);
  --button-bg-active: var(--accent-soft);
  --button-text: var(--text);
  --button-border-color: color-mix(in srgb, var(--muted) 60%, var(--line));
}

.button.app-button.button--color-error {
  --button-base-color: var(--danger-text);
}

.button.app-button.button--variant-text {
  --button-bg: transparent;
  --button-bg-hover: var(--surface-raised);
  --button-bg-active: var(--surface-raised);
  --button-text: var(--muted);
  --button-border-color: transparent;
}

.button.app-button :is(.button__content, .button__label) {
  min-width: 0;
}

.button.app-button.button--variant-outlined:not(.button--disabled):hover {
  border-color: var(--accent);
}

.button.app-button.button--color-error:not(.button--disabled):hover {
  border-color: var(--danger-text);
}

.button.app-button.button--disabled:is(:hover, :active) {
  border-color: var(--button-border-color);
  background-color: var(--button-bg);
}

.button.app-button:focus-visible {
  outline: 2px solid var(--accent);
  outline-offset: 2px;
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

.sr-only,
.select.app-select.select--compact .select__label,
.textfield.app-text-field--hidden-label .field__label {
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
