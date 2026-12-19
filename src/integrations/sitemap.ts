// sitemap.xml in jekyll-sitemap's format: posts (lastmod = post date), then pages, then static HTML/PDF files
// (lastmod = file time). Walks the build output so every generated or static page is listed.
import type { AstroIntegration } from "astro";
import { readdir, stat, writeFile } from "node:fs/promises";
import { join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const SITE = "https://vcz.fr";
const POST = /^\/blog\/.+\/(\d{4})\/(\d{2})\/(\d{2})\/[^/]+\.html$/;

async function* walk(dir: string): AsyncGenerator<string> {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
        const path = join(dir, entry.name);
        if (entry.isDirectory()) yield* walk(path);
        else yield path;
    }
}

const isoDate = (d: Date) => `${d.toISOString().slice(0, 19)}+00:00`;
const xmlEscape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const url = (loc: string, lastmod?: string) =>
    `<url>\n<loc>${xmlEscape(SITE + encodeURI(loc))}</loc>\n${lastmod ? `<lastmod>${lastmod}</lastmod>\n` : ""}</url>\n`;

export default function sitemap(): AstroIntegration {
    let publicDir: string;
    return {
        name: "jekyll-sitemap",
        hooks: {
            "astro:config:done": ({ config }) => {
                publicDir = fileURLToPath(config.publicDir);
            },
            "astro:build:done": async ({ dir }) => {
                const out = fileURLToPath(dir);
                const posts: string[] = [];
                const pages: string[] = [];
                const statics: string[] = [];
                for await (const file of walk(out)) {
                    const path = `/${relative(out, file)}`;
                    if (!/\.(html|pdf)$/.test(path) || path === "/404.html") continue;
                    const loc = path.replace(/\/index\.html$/, "/");
                    const post = POST.exec(path);
                    const isStatic = await stat(join(publicDir, path)).then(() => true, () => false);
                    if (post) posts.push(url(loc, `${post[1]}-${post[2]}-${post[3]}T00:00:00+00:00`));
                    else if (isStatic) statics.push(url(loc, isoDate((await stat(file)).mtime)));
                    else pages.push(url(loc));
                }
                const xml =
                    `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance" ` +
                    `xsi:schemaLocation="http://www.sitemaps.org/schemas/sitemap/0.9 http://www.sitemaps.org/schemas/sitemap/0.9/sitemap.xsd" ` +
                    `xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${[...posts.sort(), ...pages.sort(), ...statics.sort()].join("")}</urlset>\n`;
                await writeFile(join(out, "sitemap.xml"), xml);
            },
        },
    };
}
