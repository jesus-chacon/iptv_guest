<script setup lang="ts">
import { TextField } from "@jcca/share_components/core";
import { useTemplateRef, watchPostEffect } from "vue";

const props = defineProps<{
  modelValue: string;
  type: "search" | "url";
  label: string;
  placeholder?: string;
  hideLabel?: boolean;
  maxLength?: number;
  readOnly?: boolean;
}>();

const emit = defineEmits<{ "update:modelValue": [value: string] }>();

const field = useTemplateRef<{ $el: HTMLElement }>("field");
let composing = false;

const nativeInput = () => field.value?.$el.querySelector("input");

const update = (value: string) => {
  if (!props.readOnly && !composing && value !== props.modelValue) {
    emit("update:modelValue", value);
  }
};

const endComposition = (event: CompositionEvent) => {
  composing = false;

  if (event.target instanceof HTMLInputElement) update(event.target.value);
};

const select = () => {
  const input = nativeInput();
  input?.focus();
  input?.select();
};

// JCCA 3.2 forwards extra attributes to the wrapper, not to the native input.
watchPostEffect(() => {
  const input = nativeInput();
  if (!input) return;

  input.type = props.type;
  input.readOnly = props.readOnly ?? false;

  if (props.maxLength === undefined) {
    input.removeAttribute("maxlength");
  } else {
    input.maxLength = props.maxLength;
  }
});

defineExpose({ select });
</script>

<template>
  <TextField
    ref="field"
    class="app-text-field"
    :class="{ 'app-text-field--hidden-label': hideLabel }"
    :modelValue="modelValue"
    :label="label"
    :placeholder="placeholder"
    :gutterBottom="false"
    @update:modelValue="update"
    @compositionstart="composing = true"
    @compositionend="endComposition"
  />
</template>
