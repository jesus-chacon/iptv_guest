import { ref, shallowRef, watch } from "vue";

import type { ComputedRef } from "vue";

import { CatalogRequestError, readCatalog } from "../Services/Catalog";

type RequestState = "idle" | "loading" | "ready" | "notFound" | "error";

export const useCatalogRequest = <T>(url: ComputedRef<string | null>, keepPrevious = false) => {
  const data = shallowRef<T | null>(null);
  const state = ref<RequestState>("idle");
  const revision = ref(0);

  watch(
    [url, revision],
    async ([path], _previous, onCleanup) => {
      if (!keepPrevious || !path) data.value = null;

      if (!path) {
        state.value = "idle";
        return;
      }

      const controller = new AbortController();
      onCleanup(() => controller.abort());
      state.value = "loading";

      try {
        const result = await readCatalog<T>(path, controller.signal);

        if (controller.signal.aborted) return;

        data.value = result;
        state.value = "ready";
      } catch (error) {
        if (controller.signal.aborted) return;

        state.value = error instanceof CatalogRequestError && error.status === 404 ? "notFound" : "error";
      }
    },
    { immediate: true }
  );

  const retry = () => {
    revision.value++;
  };

  return { data, state, retry };
};
