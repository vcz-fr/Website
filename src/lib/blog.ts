import { getCollection } from "astro:content";
import { numberOfWords, stripHtml, truncateWords } from "./liquid";

export interface Post {
    /** The URL without extension */
    id: string;
    url: string;
    title: string;
    date: Date;
    categories: string[];
    tags: string[];
    html: string;
    /** The rendered post up to `<!-- READ MORE -->`, or all of it */
    excerpt: string;
    readingTime: number;
}

let cache: Promise<Post[]> | undefined;

/** All posts, oldest first (Jekyll's `site.posts` is the reverse). */
export function getPosts(): Promise<Post[]> {
    return (cache ??= (async () => {
        const entries = await getCollection("posts");
        const posts = entries.map((entry): Post => {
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
                excerpt: html.split("<!-- READ MORE -->")[0],
                readingTime: Math.ceil(numberOfWords(html) / 170),
            };
        });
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
