import { createRouter, createWebHistory } from "vue-router";

import CatalogDetailView from "../Views/CatalogDetailView.vue";
import CatalogView from "../Views/CatalogView.vue";
import DownloadsView from "../Views/DownloadsView.vue";
import HomeView from "../Views/HomeView.vue";

export default createRouter({
  history: createWebHistory(),
  routes: [
    { path: "/", name: "home", component: CatalogView },
    { path: "/titulo/:kind/:id", name: "title", component: CatalogDetailView },
    { path: "/descargas", name: "downloads", component: DownloadsView },
    { path: "/estado", name: "status", component: HomeView },
  ],
  scrollBehavior(to, from, savedPosition) {
    return savedPosition ?? (to.name !== from.name ? { top: 0 } : undefined);
  },
});
