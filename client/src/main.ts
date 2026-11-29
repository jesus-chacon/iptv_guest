import { Plugin } from "@jcca/share_components/core";
import "@jcca/share_components/core.css";
import { createPinia } from "pinia";
import { createApp } from "vue";

import App from "./App.vue";
import router from "./Router";
import i18n from "./Plugins/I18n";

const app = createApp(App);

app.use(createPinia());
app.use(i18n);
app.use(router);
app.use(Plugin, {
  theme: {},
  responsiveness: { xs: 0, sm: 576, md: 768, lg: 992, xl: 1200, xxl: 1400 },
});

app.mount("#app");
