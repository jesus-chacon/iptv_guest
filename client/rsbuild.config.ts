import { defineConfig } from "@rsbuild/core";
import { pluginVue } from "@rsbuild/plugin-vue";

export default defineConfig({
  plugins: [pluginVue()],
  source: {
    entry: { index: "./src/main.ts" },
  },
  html: {
    title: "IPTV Guest",
    mountId: "app",
  },
  server: {
    host: "127.0.0.1",
    port: 3002,
    proxy: {
      "/api": process.env.API_PROXY_TARGET ?? "http://127.0.0.1:3001",
    },
  },
});
