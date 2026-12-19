import { getCollection } from "astro:content";
import { fromHtml } from "hast-util-from-html";
import { toHtml } from "hast-util-to-html";
import { renderMarkdown } from "./markdown";
import { numberOfWords, stripHtml, truncateWords } from "./liquid";

export interface Post {
    /** Jekyll's `post.id`: the URL without extension */
    id: string;
    url: string;
    title: string;
    date: Date;
    categories: string[];
    tags: string[];
    html: string;
    /** Rendered excerpt (Markdown before `<!-- READ MORE -->`, plus link/footnote definitions) */
    excerpt: string;
    readingTime: number;
}

const EXCERPT_SEPARATOR = "<!-- READ MORE -->";
const LINK_DEFINITION = /^ {0,3}(?:(\[[^\]]+\])(:.+))$/gm;

/** Same algorithm as Jekyll's Excerpt#extract_excerpt */
function excerptSource(body: string): string {
    const at = body.indexOf(EXCERPT_SEPARATOR);
    const tail = at < 0 ? "" : body.slice(at + EXCERPT_SEPARATOR.length);
    if (!tail) return at < 0 ? body : body.slice(0, at);
    return `${body.slice(0, at)}\n\n${[...tail.matchAll(LINK_DEFINITION)].map((m) => m[0]).join("\n")}`;
}

/** Jekyll counted the words of kramdown's XHTML-style output, where `<img ... />` adds a word. */
const readingTime = (html: string) =>
    Math.ceil(numberOfWords(toHtml(fromHtml(html, { fragment: true }), { closeSelfClosing: true })) / 170);

let cache: Promise<Post[]> | undefined;

/** All posts, oldest first (Jekyll's `site.posts` is the reverse). */
export function getPosts(): Promise<Post[]> {
    return (cache ??= (async () => {
        const entries = await getCollection("posts");
        const posts = await Promise.all(
            entries.map(async (entry): Promise<Post> => {
                const [, y, m, d, slug] = /(\d{4})-(\d{2})-(\d{2})-([^/]+)$/.exec(entry.id)!;
                const { title, categories, tags } = entry.data;
                const id = `/blog/${categories.map((c) => c.toLowerCase()).join("/")}/${y}/${m}/${d}/${slug}`;
                const html = entry.rendered?.html ?? "";
                return {
                    id,
                    url: `${id}.html`,
                    title,
                    date: new Date(Date.UTC(+y, +m - 1, +d)),
                    categories,
                    tags,
                    html,
                    excerpt: await renderMarkdown(excerptSource(entry.body ?? "")),
                    readingTime: readingTime(html),
                };
            }),
        );
        return posts.sort((a, b) => a.date.getTime() - b.date.getTime() || a.id.localeCompare(b.id));
    })());
}

/** Newest first, like `site.posts` */
export const getLatestPosts = async () => [...(await getPosts())].reverse();

/** Like `site.categories`: keyed in order of first appearance, posts newest first. */
export async function getCategories(): Promise<Map<string, Post[]>> {
    const categories = new Map<string, Post[]>();
    for (const post of await getPosts()) {
        for (const c of post.categories) categories.set(c, [...(categories.get(c) ?? []), post]);
    }
    for (const posts of categories.values()) posts.reverse();
    return categories;
}

/** `post.excerpt | strip_html | truncatewords: 100` */
export const excerptPreview = (post: Post) => truncateWords(stripHtml(post.excerpt), 100);
