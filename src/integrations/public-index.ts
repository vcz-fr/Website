// Dev only: serve `public/**/index.html` for directory URLs (the standalone apps), like Cloudflare Pages does,
// including its redirect to the trailing-slash URL. Vite only serves exact public file paths.
import type { AstroIntegration } from "astro";
import { existsSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

export default function publicIndex(): AstroIntegration {
    let publicDir: string;
    return {
        name: "public-index",
        hooks: {
            "astro:config:done": ({ config }) => {
                publicDir = fileURLToPath(config.publicDir);
            },
            "astro:server:setup": ({ server }) => {
                server.middlewares.use((req, res, next) => {
                    const url = new URL(req.url ?? "/", "http://localhost");
                    let pathname: string;
                    try {
                        pathname = decodeURI(url.pathname);
                    } catch {
                        return next();
                    }
                    const dir = join(publicDir, pathname);
                    if (!dir.startsWith(publicDir) || !existsSync(dir) || !statSync(dir).isDirectory()) return next();
                    const index = join(dir, "index.html");
                    if (!existsSync(index)) return next();
                    if (!pathname.endsWith("/")) {
                        res.writeHead(308, { Location: `${url.pathname}/${url.search}` }).end();
                        return;
                    }
                    res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" }).end(readFileSync(index));
                });
            },
        },
    };
}
