<script setup lang="ts">
import { Button } from "@jcca/share_components/core";
import { computed, nextTick, ref } from "vue";
import { useI18n } from "vue-i18n";

import AppTextField from "./AppTextField.vue";

const { t } = useI18n({ useScope: "global" });

const props = defineProps<{ fileUrl: string; compact?: boolean; stacked?: boolean }>();

const input = ref<InstanceType<typeof AppTextField> | null>(null);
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
  input.value?.select();
};
</script>

<template>
  <div class="vlc-link" :class="{ 'vlc-link--stacked': stacked }">
    <AppTextField
      v-if="!compact || feedback === 'selected'"
      ref="input"
      class="vlc-link__url"
      type="url"
      :label="t('downloads.vlcUrl')"
      :modelValue="url"
      readOnly
    />

    <div class="vlc-link__actions">
      <Button class="app-button" :href="playUrl" size="small" @click="feedback = 'playHint'">
        {{ t("downloads.playVlc") }}
      </Button>

      <Button class="app-button" :href="downloadUrl" variant="outlined" color="default" size="small" download>
        {{ t("downloads.downloadLocal") }}
      </Button>

      <Button class="app-button" variant="outlined" color="default" size="small" @click="copy">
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

.vlc-link__url {
  flex: 1 1 14rem;
  min-width: 0;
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
</style>
