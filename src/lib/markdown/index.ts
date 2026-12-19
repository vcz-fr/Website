import { createMarkdownProcessor, unified } from "@astrojs/markdown-remark";
import remarkSmartypants from "remark-smartypants";
import { rehypeImages } from "./images";
import { rehypeKramdown, remarkKramdownIal } from "./plugins";

// Smart punctuation runs after the IAL plugin, otherwise `{:rel="nofollow"}` gets curly quotes.
// Settings mirror kramdown's typographic symbols: -- en dash, --- em dash, ... ellipsis, no ``backticks''.
const options = {
    gfm: true,
    smartypants: false,
    remarkPlugins: [remarkKramdownIal, [remarkSmartypants, { backticks: false, dashes: "oldschool", ellipses: true }]],
    rehypePlugins: [rehypeKramdown, rehypeImages],
} as const;

export const markdownProcessor = unified(options as Parameters<typeof unified>[0]);

let renderer: ReturnType<typeof createMarkdownProcessor> | undefined;

/** Renders a Markdown string with the same pipeline as content files (for data-driven snippets). */
export async function renderMarkdown(source: string): Promise<string> {
    renderer ??= createMarkdownProcessor({ ...(options as object), syntaxHighlight: false });
    return (await (await renderer).render(source)).code;
}
