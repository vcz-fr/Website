// Atom feed, same shape as jekyll-feed's
import type { APIRoute } from "astro";
import { getLatestPosts } from "../lib/blog";
import { normalizeWhitespace, stripHtml, xmlEscape, xmlSchemaDate } from "../lib/liquid";
import { renderMarkdown } from "../lib/markdown";

const SITE = "https://vcz.fr";
const AUTHOR = "Vincenzo Scalzi";
const LIMIT = 50;
const cdata = (s: string) => `<![CDATA[${s.replaceAll("]]>", "]]]]><![CDATA[>")}]]>`;

export const GET: APIRoute = async () => {
    const posts = (await getLatestPosts()).slice(0, LIMIT);
    const entries = await Promise.all(
        posts.map(async (post) => {
            // `title | smartify | strip_html | normalize_whitespace | xml_escape`
            const title = xmlEscape(normalizeWhitespace(stripHtml(await renderMarkdown(post.title))));
            const summary = normalizeWhitespace(stripHtml(post.excerpt));
            const terms = [...post.categories, ...post.tags].map((t) => `<category term="${xmlEscape(t)}" />`).join("");
            return (
                `<entry><title type="html">${title}</title>` +
                `<link href="${SITE}${post.url}" rel="alternate" type="text/html" title="${title}" />` +
                `<published>${xmlSchemaDate(post.date)}</published><updated>${xmlSchemaDate(post.date)}</updated>` +
                `<id>${SITE}${xmlEscape(post.id)}</id>` +
                `<content type="html" xml:base="${SITE}${xmlEscape(post.url)}">${cdata(post.html.trim())}</content>` +
                `<author><name>${AUTHOR}</name></author>${terms}` +
                (summary ? `<summary type="html">${cdata(summary)}</summary>` : "") +
                `</entry>`
            );
        }),
    );
    const body =
        `<?xml version="1.0" encoding="utf-8"?><feed xmlns="http://www.w3.org/2005/Atom" >` +
        `<generator uri="https://astro.build/">Astro</generator>` +
        `<link href="${SITE}/feed.xml" rel="self" type="application/atom+xml" /><link href="${SITE}/" rel="alternate" type="text/html" />` +
        `<updated>${xmlSchemaDate(new Date())}</updated><id>${SITE}/feed.xml</id><author><name>${AUTHOR}</name></author>` +
        entries.join("") +
        `</feed>`;
    return new Response(body, { headers: { "Content-Type": "application/atom+xml; charset=utf-8" } });
};
