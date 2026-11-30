<script setup lang="ts">
import { Button, Dialog } from "@jcca/share_components/core";
import { nextTick, ref, useId, watch } from "vue";
import { useI18n } from "vue-i18n";

import BrowserPlayer from "./BrowserPlayer.vue";
import PreviewPlayer from "./PreviewPlayer.vue";

const { t } = useI18n({ useScope: "global" });

defineProps<{
  downloadId?: string;
  previewPath?: string;
  extension: string | null;
  title: string;
  canDownload?: boolean;
  hideTrigger?: boolean;
}>();

const emit = defineEmits<{ download: [] }>();

const titleId = `browser-playback-${useId()}`;
const header = ref<HTMLElement | null>(null);
const dialogMounted = ref(false);
const opened = ref(false);
let trigger: HTMLElement | null = null;

const open = async (event: Event) => {
  if (dialogMounted.value) return;

  trigger = event.currentTarget instanceof HTMLElement ? event.currentTarget : null;
  dialogMounted.value = true;

  // JCCA locks page scrolling when its open prop changes.
  await nextTick();
  opened.value = true;
};

const close = () => {
  opened.value = false;
  dialogMounted.value = false;
};

const download = () => {
  close();
  emit("download");
};

const onDialogKeydown = (event: KeyboardEvent) => {
  if (event.key === "Escape" && event.defaultPrevented) event.stopPropagation();
};

watch(
  header,
  (element, _, onCleanup) => {
    const dialog = element?.closest<HTMLElement>('[role="dialog"]');
    if (!element || !dialog) return;

    const app = document.getElementById("app");
    const wasInert = app?.inert ?? false;
    const opener = trigger;

    dialog.setAttribute("aria-labelledby", titleId);
    dialog.addEventListener("keydown", onDialogKeydown);

    if (app) app.inert = true;
    element.querySelector("button")?.focus();

    onCleanup(() => {
      dialog.removeEventListener("keydown", onDialogKeydown);

      if (app) app.inert = wasInert;
      if (opener?.isConnected) opener.focus();
    });
  },
  { flush: "post" }
);
</script>

<template>
  <Button
    v-if="!hideTrigger && (extension?.toLowerCase() === 'mp4' || extension?.toLowerCase() === 'mkv')"
    class="app-button"
    type="button"
    variant="outlined"
    color="default"
    size="small"
    :aria-label="t(previewPath ? 'preview.openTitle' : 'player.openTitle', { title })"
    aria-haspopup="dialog"
    @click="open"
  >
    {{ t(previewPath ? "preview.open" : "player.open") }}
  </Button>

  <Dialog v-if="dialogMounted" :open="opened" size="x-large" :clickOutSide="false" @onClose="close">
    <template #title>
      <header ref="header" class="browser-playback__header">
        <h2 :id="titleId">{{ title }}</h2>

        <Button
          class="app-button"
          type="button"
          variant="outlined"
          color="default"
          size="small"
          @click="close"
        >
          {{ t("player.close") }}
        </Button>
      </header>
    </template>

    <template #content>
      <PreviewPlayer
        v-if="previewPath"
        :path="previewPath"
        :title="title"
        :canDownload="canDownload"
        @download="download"
      />

      <BrowserPlayer
        v-else-if="downloadId && extension"
        :downloadId="downloadId"
        :extension="extension"
        :title="title"
      />
    </template>
  </Dialog>
</template>

<style scoped>
:global(.dialog_overlay:has(> .dialog > .browser-playback__header)) {
  --browser-playback-gutter: clamp(0.75rem, 3vw, 1.5rem);

  padding: var(--browser-playback-gutter);
  background-color: rgb(0 0 0 / 75%);
}

:global(.dialog:has(> .browser-playback__header)) {
  --input-bg: var(--surface);

  width: min(100%, 70rem);
  min-height: min(24rem, calc(100dvh - 2 * var(--browser-playback-gutter)));
  max-height: calc(100dvh - 2 * var(--browser-playback-gutter));
  border-color: var(--line);
  border-radius: 1rem;
}

:global(.dialog:has(> .browser-playback__header) > .dialog__content) {
  display: flex;
  flex-direction: column;
  padding: clamp(1rem, 3vw, 2rem);
  max-height: none;
  overscroll-behavior: contain;
  color: var(--text);
}

:global(.dialog:has(> .browser-playback__header) .select.app-select .select__control) {
  height: auto;
}

:global(.dialog:has(> .browser-playback__header) .select.app-select .select__button) {
  position: relative;
  height: var(--input-height);
}

:global(.dialog:has(> .browser-playback__header) .select.app-select .select__menu) {
  position: static;
  max-height: min(15rem, 34dvh);
  overscroll-behavior: contain;
}

.browser-playback__header {
  display: flex;
  flex-shrink: 0;
  align-items: center;
  justify-content: space-between;
  gap: 1rem;
  padding: 0.85rem clamp(1rem, 3vw, 2rem);
  border-bottom: 1px solid var(--line);
}

.browser-playback__header h2 {
  min-width: 0;
  margin: 0;
  font-size: clamp(1.15rem, 2.1vw, 1.5rem);
  overflow-wrap: anywhere;
}
</style>
