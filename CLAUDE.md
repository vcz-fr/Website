# vcz.fr

Personal website: home pages, blog, portfolio, slide archive and small browser apps. Astro 7, static output, built with
npm (`npm run build` → `dist/`, `npm run dev`, `npm run preview`) and hosted on Cloudflare Pages (build command
`npm run build`, output `dist`, build system v3).

## Working agreement

- **Git:** never commit, push or stage. The owner commits himself.
- **Assessments** ("assess", "suggest", "analyze", "what remains"): reply with a numbered, ranked list, each item with
  its impact or lines saved and what it costs, then a short pick. Change no code until items are chosen. Number items
  so they can be picked by number, and keep the numbering unambiguous within a reply.
- **Less code is the default, not a dogma.** Prefer deleting code and using what the platform or Astro already
  provides. Bend the rule when extra code buys a clearly better outcome (performance on old hardware, accessibility,
  data safety), and say so.
- **Native over custom:** browser UI and behaviour win over site-specific replacements. Browser features such as find 
- (⌘+F) must keep working, so never virtualise lists or hide text from the DOM.
- **No custom build scripts or integrations** when Astro or Vite can do the job natively.
- **Preserve, then simplify:** when porting or refactoring, first reproduce the existing output exactly (markup and
  visuals, byte for byte where possible) and prove it by comparing builds; simplify only in a separate, agreed pass.
- **Preferences can change mid-way.** When a request reverses an earlier choice, follow it and point out what the
  earlier choice was protecting (for example, removing the ↑/↓ rule buttons left keyboard users unable to reorder).

## Browser support

- **Baseline widely available** by default. A newly available feature needs a fallback or the owner's approval.
- Exceptions may be granted, such as `content-visibility` in Batch Replace, PDF Recombine and
  `Uint8Array.prototype.toBase64` / `Uint8Array.fromBase64` in Fowler.
- Users may run current browsers on old hardware: measure performance with large inputs (hundreds of PDF pages, tens of
  thousands of strings) and keep the main thread free.

## Layout

| Path | What it holds |
|---|---|
| `src/layouts/Default.astro` | The only layout: `<head>`, menu, canonical link. Pages pass `title`, `description`, `active` |
| `src/pages/` | Text pages in Markdown (`index.md`, `skills.md`, `slides/index.md`), Astro pages, `feed.xml.ts` |
| `src/pages/apps/<app>/index.astro` | One page per app, page text written as HTML |
| `src/scripts/<app>/` | App scripts, bundled by Vite; `src/scripts/files.js` holds the shared download and file picker |
| `src/styles/` | Plain CSS with native nesting; `vars.css` holds colours with `light-dark()`; `apps/` per-app styles |
| `src/content/posts/YYYY/YYYY-MM-DD-slug.md` | Blog posts: `title`, `categories`, `tags`; `<!-- READ MORE -->` ends the excerpt |
| `src/data/*.json` | Navigation, portfolio, resume, social links |
| `src/lib/` | Blog helpers (`blog.ts`), text and date helpers (`liquid.ts`), Markdown pipeline (`markdown/`) |
| `src/slides/<deck>.html` | Slide deck markup, built by `src/pages/slides/[deck]/index.astro` with reveal.js |
| `public/` | Served as-is: fonts, images, vendored reveal.js and pdf.js, PDFs, `_headers`, `robots.txt` |
| `functions/api/unlink.ts` | Cloudflare Pages Function behind the Unlink app; needs `wrangler pages dev` to run locally |

## Pitfalls

- **`.gitignore` is deny-all with an allowlist.** A new file type or root file is silently ignored until it is
  allowlisted. Check with `git check-ignore --no-index -v <path>`.
- **Content Security Policy** (`public/_headers`): no inline scripts. That is why `vite.build.assetsInlineLimit` is 0;
  without it, small bundled scripts would be inlined and blocked. The slides' inline `Reveal.initialize` script is
  allowed by its hash: update the hash if that script changes. Any new third-party origin needs a CSP change.
- **Markdown cache:** Astro caches rendered Markdown. After changing `src/lib/markdown/*`, delete `node_modules/.astro`
  before building, and clear the Cloudflare build cache once.
- **URLs on Cloudflare:** `/page.html` redirects to `/page`, and folder pages redirect to their trailing slash. Folder
  routes must match `FOLDER_PAGE` in `astro.config.mjs`, or the sitemap lists URLs that redirect.
- **Lockfile:** it must keep the Linux builds of native packages (rolldown, lightningcss, sharp), or Cloudflare's build
  fails. If npm drops them, regenerate it from a clean `node_modules` (npm/cli#4828).
- **External links:** Markdown links to other sites get `rel="nofollow"` automatically; in `.astro` pages, add it by
  hand.
- **Images:** post images get their dimensions and lazy loading at build time. Portfolio images are AVIF only:
  `public/assets/img/portfolio/<n>.avif`, referenced by number in `portfolio.json`.
- **Icon font:** `public/assets/font/icon.woff2` has no source in the repo; glyphs are added by editing the font file.
  The Batch Replace glyph comes from Tabler Icons (MIT).
- **Slides CSS is purged** of rules no deck used. A deck using a new Reveal feature may need rules restored from the
  original `public/assets/css/slides.css` in git history (commit `1bf7187`).
- **pdf.js** stays vendored in `public/apps/pdf-recombine/` and is loaded with a dynamic `import()` marked
  `@vite-ignore`, so Vite doesn't bundle it twice. Upgrade by replacing the legacy build files, including `wasm/` and
  `iccs/`.

## Verifying changes

- There is no test suite. Build, then check the affected pages and apps in a browser, with the CSP applied, and look
  for console errors.
- For refactors meant to preserve output, compare the new `dist/` with a copy of the previous build.
- In sandboxed Claude sessions, local ports may be blocked: preview the build with the `astro-preview` configuration
  in `.claude/launch.json`. If npm can't write its cache, set `npm_config_cache` to a writable folder.
