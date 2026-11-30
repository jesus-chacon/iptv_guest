<script setup lang="ts">
import { Select } from "@jcca/share_components/core";

defineProps<{
  label: string;
  options: { value: string; label: string }[];
  disabled?: boolean;
}>();

const selected = defineModel<string>({ required: true });
</script>

<template>
  <Select
    v-model="selected"
    class="app-select"
    :label="label"
    :options="options"
    :gutterBottom="false"
    :disabled="disabled"
  />
</template>
