// @ts-check
import { defineConfig } from "astro/config";
import { markdownProcessor } from "./src/lib/markdown/index.ts";
import sitemap from "@astrojs/sitemap";

// Folder pages are served with a trailing slash (Cloudflare redirects /apps to /apps/); the sitemap lists them so
const FOLDER_PAGE = /^\/(apps|slides)(\/[\w-]+)?$|^\/blog(\/all(\/\d+)?)?$/;

export default defineConfig({
    site: "https://vcz.fr",
    // Same URLs as Jekyll: about.astro -> about.html, about/index.astro -> about/index.html
    build: { format: "preserve", inlineStylesheets: "always" },
    trailingSlash: "ignore",
    markdown: { processor: markdownProcessor, shikiConfig: { theme: "night-owl" } },
    integrations: [sitemap({ serialize: (item) => (FOLDER_PAGE.test(new URL(item.url).pathname) ? { ...item, url: `${item.url}/` } : item) })],
    vite: {
        // Astro inlines bundled scripts under this size into the page; the CSP allows no inline scripts, so never inline
        build: { assetsInlineLimit: 0 },
        // Batch's worker imports a module
        worker: { format: "es" },
    },
});
