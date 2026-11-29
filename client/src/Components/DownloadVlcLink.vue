<script setup lang="ts">
import { Button } from "@jcca/share_components/core";
import { computed, nextTick, ref } from "vue";
import { useI18n } from "vue-i18n";

const { t } = useI18n({ useScope: "global" });

const props = defineProps<{ fileUrl: string; compact?: boolean; stacked?: boolean }>();

const input = ref<HTMLInputElement | null>(null);
const feedback = ref<"copied" | "selected" | "playHint" | null>(null);

const url = computed(() => new URL(props.fileUrl, window.location.origin).href);
const playUrl = computed(() => `iptv-guest-vlc://play/${url.value}`);
const downloadUrl = computed(() => {
  const attachment = new URL(url.value);
  attachment.searchParams.set("attachment", "1");

  return attachment.href;
});

const copy = async () => {
  if (navigator.clipboard) {
    try {
      await navigator.clipboard.writeText(url.value);
      feedback.value = "copied";
      return;
    } catch {
      // Allow manual copying when the clipboard is unavailable.
    }
  }

  feedback.value = "selected";
  await nextTick();
  input.value?.focus();
  input.value?.select();
};
</script>

<template>
  <div class="vlc-link" :class="{ 'vlc-link--stacked': stacked }">
    <label v-if="!compact || feedback === 'selected'" class="vlc-link__label">
      {{ t("downloads.vlcUrl") }}

      <input ref="input" class="vlc-link__url" type="url" :value="url" readonly />
    </label>

    <div class="vlc-link__actions">
      <Button
        class="catalog-button catalog-button--action catalog-button--primary"
        :href="playUrl"
        size="small"
        @click="feedback = 'playHint'"
      >
        {{ t("downloads.playVlc") }}
      </Button>

      <Button
        class="catalog-button catalog-button--action"
        :href="downloadUrl"
        variant="outlined"
        size="small"
        download
      >
        {{ t("downloads.downloadLocal") }}
      </Button>

      <Button class="catalog-button catalog-button--action" variant="outlined" size="small" @click="copy">
        {{ t(compact && feedback === "copied" ? "downloads.copied" : "downloads.copy") }}
      </Button>

      <slot name="actions" />
    </div>

    <span
      v-if="feedback"
      :class="compact && feedback === 'copied' ? 'sr-only' : 'vlc-link__feedback'"
      role="status"
    >
      {{ t(`downloads.${feedback}`) }}
    </span>
  </div>
</template>

<style scoped>
.vlc-link {
  display: flex;
  flex-wrap: wrap;
  align-items: end;
  gap: 0.5rem;
  min-width: 0;
}

.vlc-link__label {
  display: grid;
  flex: 1 1 14rem;
  gap: 0.25rem;
  min-width: 0;
  color: var(--muted);
  font-size: 0.82rem;
}

.vlc-link__url {
  width: 100%;
  min-height: 2.35rem;
  padding: 0.4rem 0.6rem;
  border: 1px solid var(--line);
  border-radius: 0.55rem;
  background: var(--background);
  color: var(--text);
}

.vlc-link__actions {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 0.5rem;
  min-width: 0;
}

.vlc-link__feedback {
  flex-basis: 100%;
  color: var(--muted);
  font-size: 0.83rem;
}

.vlc-link--stacked {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
}

.vlc-link--stacked .vlc-link__label {
  grid-template-columns: minmax(0, 1fr);
}
</style>
