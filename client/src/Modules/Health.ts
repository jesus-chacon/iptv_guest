import { defineStore } from "pinia";
import { ref } from "vue";

import { isServerOnline } from "../Services/Health";

type ServerStatus = "loading" | "online" | "offline";

export const useHealthStore = defineStore("health", () => {
  const status = ref<ServerStatus>("loading");

  const refresh = async (): Promise<void> => {
    status.value = "loading";

    try {
      status.value = (await isServerOnline()) ? "online" : "offline";
    } catch {
      status.value = "offline";
    }
  };

  return { status, refresh };
});
