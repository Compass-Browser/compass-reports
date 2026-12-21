// The dashboard (Vue, Vue Router, Nuxt UI), built by scripts/build.mjs into
// one HTML file that the Worker serves at /admin. Everything it needs is
// bundled: no fonts, icons or scripts are fetched from anywhere else, so the
// Worker's hash covers the page too.
import vue from "@vitejs/plugin-vue";
import ui from "@nuxt/ui/vite";
import { readdirSync, readFileSync } from "node:fs";
import { defineConfig } from "vite";

// Every icon the code names, bundled from @iconify-json/lucide. Nuxt UI's
// own scan only reads .vue files, and an icon that isn't bundled would be
// fetched from Iconify's API (which the CSP blocks).
const src = `${import.meta.dirname}/src`;
const icons = [
  ...new Set(
    readdirSync(src, { recursive: true })
      .map(String)
      .filter((f) => /\.(ts|vue)$/.test(f))
      .flatMap((f) => readFileSync(`${src}/${f}`, "utf8").match(/i-lucide-[a-z0-9-]+/g) ?? []),
  ),
].sort();

export default defineConfig({
  root: import.meta.dirname,
  base: "./",
  plugins: [
    vue(),
    ui({
      ui: { colors: { primary: "blue", neutral: "zinc" } },
      icon: { clientBundle: { icons, scan: true } },
      router: true,
      dts: false,
    }),
  ],
  build: {
    outDir: "../dist/dashboard",
    emptyOutDir: true,
    sourcemap: false,
    // Fonts and anything else as data: URLs, so the page is one file.
    assetsInlineLimit: () => true,
    cssCodeSplit: false,
    modulePreload: false,
    reportCompressedSize: false,
    chunkSizeWarningLimit: 4096,
    rolldownOptions: { output: { codeSplitting: false, entryFileNames: "app.js", assetFileNames: "app[extname]" } },
  },
  logLevel: "warn",
});
