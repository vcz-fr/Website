// @ts-check
import { defineConfig } from "astro/config";
import { markdownProcessor } from "./src/lib/markdown/index.ts";
import publicIndex from "./src/integrations/public-index.ts";
import sitemap from "./src/integrations/sitemap.ts";

export default defineConfig({
    site: "https://vcz.fr",
    // Same URLs as Jekyll: about.astro -> about.html, about/index.astro -> about/index.html
    build: { format: "preserve", inlineStylesheets: "always" },
    trailingSlash: "ignore",
    compressHTML: false,
    markdown: { processor: markdownProcessor, syntaxHighlight: false },
    integrations: [sitemap(), publicIndex()],
});
