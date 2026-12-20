import { unified } from "@astrojs/markdown-remark";
import type { Element, Root } from "hast";
import remarkSmartypants from "remark-smartypants";
import { visit } from "unist-util-visit";
import { rehypeImages } from "./images";

/** Links to other sites get rel="nofollow"; vcz.fr and its subdomains are this site's own */
function rehypeExternalLinks() {
    return (tree: Root) =>
        visit(tree, "element", (node: Element) => {
            const href = node.tagName === "a" ? String(node.properties.href ?? "") : "";
            if (/^https?:\/\//.test(href) && !/^https?:\/\/([\w-]+\.)*vcz\.fr(\/|$)/.test(href)) node.properties.rel = ["nofollow"];
        });
}

// Typographic symbols as kramdown had them: -- en dash, --- em dash, ... ellipsis, no ``backticks''
export const markdownProcessor = unified({
    gfm: true,
    smartypants: false,
    remarkPlugins: [[remarkSmartypants, { backticks: false, dashes: "oldschool", ellipses: true }]],
    rehypePlugins: [rehypeImages, rehypeExternalLinks],
    // The "Footnotes" heading GFM adds is hidden by default: shown, as the posts had it
    remarkRehype: { footnoteLabelProperties: {} },
} as Parameters<typeof unified>[0]);
