// Hash routes (/admin#/analytics/overview?days=30), so the Worker serves
// one page and needs no fallback routes under Access. Filters live in the
// query, so a view can be linked.
import { createRouter, createWebHashHistory } from "vue-router";

export const ANALYTICS = [
  { name: "overview", label: "Overview", icon: "i-lucide-layout-dashboard" },
  { name: "stability", label: "Stability", icon: "i-lucide-activity" },
  { name: "features", label: "Features", icon: "i-lucide-sparkles" },
  { name: "setup", label: "Setup", icon: "i-lucide-sliders-horizontal" },
  { name: "settings", label: "Settings usage", icon: "i-lucide-settings" },
  { name: "audience", label: "Audience", icon: "i-lucide-globe" },
] as const;

export const router = createRouter({
  history: createWebHashHistory(),
  routes: [
    { path: "/", redirect: "/reports" },
    {
      path: "/reports/:id?",
      name: "reports",
      component: () => import("./pages/ReportsPage.vue"),
    },
    { path: "/analytics", redirect: "/analytics/overview" },
    { path: "/analytics/overview", name: "overview", component: () => import("./pages/analytics/OverviewPage.vue") },
    { path: "/analytics/stability", name: "stability", component: () => import("./pages/analytics/StabilityPage.vue") },
    { path: "/analytics/features", name: "features", component: () => import("./pages/analytics/FeaturesPage.vue") },
    { path: "/analytics/setup", name: "setup", component: () => import("./pages/analytics/SetupPage.vue") },
    { path: "/analytics/settings", name: "settings", component: () => import("./pages/analytics/SettingsPage.vue") },
    { path: "/analytics/audience", name: "audience", component: () => import("./pages/analytics/AudiencePage.vue") },
    { path: "/:rest(.*)*", redirect: "/reports" },
  ],
});
